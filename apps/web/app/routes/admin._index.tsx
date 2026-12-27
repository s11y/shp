import { useEffect, useState } from "react";
import { Form, useNavigation } from "react-router";
import { z } from "zod";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, getHomePage, getThemeSettings, savePageSections } from "../../src/db/repo";
import { SNS_PLATFORMS, Sections, SnsPlatform, blockImages, pageImageKeys, type Section } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { checkImage, deleteImage, putImage, type CheckedImage, type ImageKind } from "../../src/storage/r2";
import { ImagePicker, ImageUploads, useImagePick, useImagePicks, type ImageSlot } from "../admin/image-picker";
import {
  AddBlockMenu,
  BlockRow,
  blockUploads,
  DraftBlock,
  editorBlock,
  imageField,
  isDrawable,
  keyedBlock,
  storedBlock,
  withSharedColors,
  type EditorBlock,
} from "../admin/blocks";
import { ColorField } from "../admin/color-field";
import { rejected, saved, useFlash, type FieldErrors } from "../admin/flash";
import { Icon, iconButton, ListRow, PLUS, useFocusAfterRender } from "../admin/list-row";
import { OpenInBrowserField, rowSubtitle } from "../admin/open-in-browser";
import { Card, inputClass, PageHeader } from "../admin/ui";
import { Field } from "../components/form";
import { PreviewFrame, WithPreview } from "../components/preview";
import { resizeAvatar, resizeBlockImage } from "../lib/resize-image";
import { SnsIcon, snsLabel } from "../storefront/icons";
import { mediaPath } from "../storefront/media";
import { THEMES } from "../themes";
import { contrast } from "../themes/color";
import { linkLook } from "../themes/page-vars";
import type { Route } from "./+types/admin._index";

type SnsRow = { platform: SnsPlatform; url: string; openInBrowser?: boolean };
type EditorState = { displayName: string; bio: string; textColor?: string; blocks: EditorBlock[]; sns: SnsRow[]; removeAvatar: boolean };

// Loose shape only. The domain schemas (Sections) do the real validation.
const Payload = z.object({
  displayName: z.string(),
  bio: z.string(),
  textColor: z.string().optional(),
  blocks: z.array(DraftBlock),
  sns: z.array(z.object({ platform: SnsPlatform, url: z.string(), openInBrowser: z.boolean().optional() })),
  removeAvatar: z.boolean(),
});

// Section paths ([1, "blocks", 2, "slides", 0, "url"]) become the field names the form uses ("blocks.2.slides.0.url").
function fieldName(path: PropertyKey[]): string {
  const [section, ...rest] = path as [number, ...(string | number)[]];
  if (section === 0) return String(rest[0]);
  if (section === 1) return rest.join(".");
  return `sns.${rest[1]}.${rest[2]}`;
}

// Stands in for the key of an image that is not uploaded yet, while the rest is validated.
const PENDING_KEY = "blocks/00000000-0000-0000-0000-000000000000.png";

function toSections(state: EditorState, avatarKey: string | null, keyOf: (id: string) => string | undefined): unknown[] {
  return [
    { type: "profile", avatarKey, displayName: state.displayName.trim(), bio: state.bio, textColor: state.textColor },
    { type: "blocks", blocks: state.blocks.map((block) => keyedBlock(storedBlock(block), keyOf)) },
    { type: "sns", accounts: state.sns.map((a) => ({ ...a, url: a.url.trim() })) },
  ];
}

function pick<T extends Section["type"]>(sections: Section[], type: T): Extract<Section, { type: T }> | undefined {
  return sections.find((s): s is Extract<Section, { type: T }> => s.type === type);
}

async function loadStudio(request: Request, env: Env) {
  const { studioId } = await requirePermission(request, env, "editSite");
  return { studioId, db: createDb(env.DB) };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { studioId, db } = await loadStudio(request, context.cloudflare.env);
  const [page, theme] = await Promise.all([getHomePage(db, studioId), getThemeSettings(db, studioId)]);
  const sections = page?.sections ?? [];
  const profile = pick(sections, "profile");
  const blocks = pick(sections, "blocks")?.blocks ?? [];
  return {
    avatarKey: profile?.avatarKey ?? null,
    // The stored image of each id that has one.
    images: Object.fromEntries(blockImages(blocks)),
    initial: {
      displayName: profile?.displayName ?? "",
      bio: profile?.bio ?? "",
      textColor: profile?.textColor,
      blocks: blocks.map(editorBlock),
      sns: pick(sections, "sns")?.accounts ?? [],
      removeAvatar: false,
    } satisfies EditorState,
    theme: theme ? { themeKey: theme.themeKey, settings: theme.settings } : DEFAULT_THEME,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { studioId, db } = await loadStudio(request, env);
  const form = await request.formData();

  let payload: z.infer<typeof Payload>;
  try {
    payload = Payload.parse(JSON.parse(String(form.get("payload"))));
  } catch {
    return rejected({ form: ["フォームの内容を読み取れませんでした。ページを再読み込みしてください"] });
  }

  const page = await getHomePage(db, studioId);
  if (!page) return rejected({ form: ["公開ページが見つかりません"] });
  // Current keys come from the database, never from the client.
  const currentKey = pick(page.sections, "profile")?.avatarKey ?? null;
  const currentImages = new Map(blockImages(pick(page.sections, "blocks")?.blocks ?? []).map(([id, image]) => [id, image.key]));

  const errors: FieldErrors = {};
  const checkUpload = async (field: string, errorKey: string): Promise<CheckedImage | null> => {
    const file = form.get(field);
    if (!(file instanceof File) || file.size === 0) return null;
    const checked = await checkImage(file);
    if (checked.ok) return checked;
    errors[errorKey] = [checked.error];
    return null;
  };
  const avatar = await checkUpload("avatar", "avatar");
  const uploads: { id: string; image: CheckedImage }[] = [];
  for (const [i, block] of payload.blocks.entries()) {
    for (const { id, path, required } of blockUploads(block)) {
      const errorKey = `blocks.${i}.${path}`;
      const image = await checkUpload(imageField(id), errorKey);
      if (image) uploads.push({ id, image });
      else if (required && !currentImages.has(id)) errors[errorKey] ??= ["画像を選んでください"];
    }
  }

  const clearsAvatar = payload.removeAvatar && !avatar;
  const draftKey = clearsAvatar ? null : currentKey;
  const parsed = Sections.safeParse(toSections(payload, draftKey, (id) => currentImages.get(id) ?? PENDING_KEY));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) (errors[fieldName(issue.path)] ??= []).push(issue.message);
  }
  if (!parsed.success || Object.keys(errors).length > 0) return { ...rejected(errors), values: payload };

  const bucket = env.MEDIA;
  const added: string[] = [];
  const upload = async (kind: ImageKind, image: CheckedImage) => {
    const key = await putImage(bucket, kind, image);
    added.push(key);
    return key;
  };
  let sections: Section[];
  try {
    const avatarKey = avatar ? await upload("avatars", avatar) : draftKey;
    const imageKeys = new Map(currentImages);
    for (const { id, image } of uploads) imageKeys.set(id, await upload("blocks", image));
    sections = Sections.parse(toSections(payload, avatarKey, (id) => imageKeys.get(id)));
    await savePageSections(db, studioId, "", sections);
  } catch (error) {
    await Promise.all(added.map((key) => deleteImage(bucket, key)));
    throw error;
  }

  // Purges the cache of this request's origin only. If the public page is also served from
  // another origin (custom domain plus workers.dev), that copy stays until its 60 s TTL ends.
  await purgePublicPage(request.url);
  // Replaced, removed, or gone with their block. Last, so that neither the saved page nor the cached one
  // points at a deleted object.
  const used = new Set(pageImageKeys(sections));
  await Promise.all(pageImageKeys(page.sections).filter((key) => !used.has(key)).map((key) => deleteImage(bucket, key)));
  return saved();
}

type SnsEntry = SnsRow & { id: string };
type Editing = Omit<EditorState, "sns"> & { sns: SnsEntry[] };

const startEditing = (draft: EditorState): Editing => ({ ...draft, sns: draft.sns.map((a, i) => ({ ...a, id: `sns-${i}` })) });

// A block's keys end up in the order they were set, which must not count as a change.
const sortKeys = (_key: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort()) : value;

// What the server stores, so that formatting-only differences (trailing spaces) do not count as changes.
const fingerprint = (s: Editing) =>
  JSON.stringify(
    [
      s.displayName.trim(),
      s.bio,
      s.textColor,
      s.removeAvatar,
      s.blocks.map(storedBlock),
      s.sns.map((a) => [a.platform, a.url.trim(), a.openInBrowser]),
    ],
    sortKeys,
  );

const hasErrorsFor = (errors: FieldErrors, prefix: string) => Object.keys(errors).some((key) => key.startsWith(prefix));

function erroredRows(state: Editing, errors: FieldErrors): string[] {
  return [
    ...state.blocks.filter((_, i) => hasErrorsFor(errors, `blocks.${i}.`)).map((b) => b.id),
    ...state.sns.filter((_, i) => hasErrorsFor(errors, `sns.${i}.`)).map((a) => a.id),
  ];
}

function move<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

const rowSelector = (id: string, inner: string) => `[data-row="${CSS.escape(id)}"] ${inner}`;
// The first input of an open row, or what a row without one starts with.
const FIRST_FIELD = ":is(input:not([type=file]), textarea, [data-first])";

export default function AdminIndex({ loaderData, actionData }: Route.ComponentProps) {
  const [state, setState] = useState<Editing>(() => startEditing((actionData && "values" in actionData ? actionData.values : null) ?? loaderData.initial));
  const avatar = useImagePick(resizeAvatar);
  const pendingFile = avatar.picked;
  const images = useImagePicks(resizeBlockImage);
  const imageSlot = (id: string): ImageSlot => ({
    picked: images.picked[id],
    stored: loaderData.images[id],
    pick: (file) => void images.pick(id, file),
    unpick: () => images.unpick(id),
  });
  const errors: FieldErrors = actionData?.errors ?? {};
  const [open, setOpen] = useState<Set<string>>(() => new Set(erroredRows(state, errors)));
  const navigation = useNavigation();
  const saving = navigation.state !== "idle";
  useFlash(actionData?.flash);

  const patch = (next: Partial<Editing>) => setState((s) => ({ ...s, ...next }));
  const setRowOpen = (id: string, expanded: boolean) =>
    setOpen((current) => {
      const next = new Set(current);
      if (expanded) next.add(id);
      else next.delete(id);
      return next;
    });

  // A save result opens the rows it flagged and drops the files that were just stored.
  useEffect(() => {
    if (!actionData) return;
    const flagged = erroredRows(state, errors);
    setOpen((current) => (flagged.every((id) => current.has(id)) ? current : new Set([...current, ...flagged])));
    if (actionData.ok) {
      avatar.clear();
      Object.keys(images.picked).forEach(images.unpick);
    }
  }, [actionData]);

  const focusAfterRender = useFocusAfterRender();

  const moveSelectors = (id: string, dir: "up" | "down") => [
    rowSelector(id, `[data-move="${dir}"]`),
    rowSelector(id, `[data-move="${dir === "up" ? "down" : "up"}"]`),
  ];
  const toggleRow = (id: string) => {
    const expanded = !open.has(id);
    focusAfterRender([rowSelector(id, expanded ? FIRST_FIELD : "[data-edit]")]);
    setRowOpen(id, expanded);
  };
  const addRow = (id: string, next: Partial<Editing>) => {
    focusAfterRender([rowSelector(id, FIRST_FIELD)]);
    setRowOpen(id, true);
    patch(next);
  };
  const removeRow = (id: string, section: "blocks" | "sns", next: Partial<Editing>) => {
    focusAfterRender([`[data-add="${section}"]`]);
    setRowOpen(id, false);
    patch(next);
  };

  const moveBlock = (from: number, to: number) => {
    focusAfterRender(moveSelectors(state.blocks[from]!.id, to < from ? "up" : "down"));
    patch({ blocks: move(state.blocks, from, to) });
  };
  const moveSns = (from: number, to: number) => {
    focusAfterRender(moveSelectors(state.sns[from]!.id, to < from ? "up" : "down"));
    patch({ sns: move(state.sns, from, to) });
  };
  const removeBlock = (i: number) => {
    const block = state.blocks[i]!;
    blockUploads(block).forEach(({ id }) => images.unpick(id));
    removeRow(block.id, "blocks", { blocks: state.blocks.filter((_, j) => j !== i) });
  };
  const setBlock = (i: number, block: EditorBlock) => patch({ blocks: state.blocks.map((b, j) => (j === i ? block : b)) });
  const setSns = (i: number, change: Partial<SnsRow>) =>
    patch({ sns: state.sns.map((a, j) => (j === i ? { ...a, ...change } : a)) });

  const onAvatarPick = async (file: File | undefined) => {
    await avatar.pick(file);
    if (file) patch({ removeAvatar: false });
  };

  const draft: EditorState = { ...state, sns: state.sns.map(({ id, ...account }) => account) };
  const dirty = pendingFile !== null || Object.keys(images.picked).length > 0 || fingerprint(state) !== fingerprint(startEditing(loaderData.initial));

  const avatarSrc = pendingFile?.url ?? (state.removeAvatar ? null : undefined);
  const shownAvatar = avatarSrc !== undefined ? avatarSrc : loaderData.avatarKey ? mediaPath(loaderData.avatarKey) : null;
  const previewProfile = {
    type: "profile" as const,
    avatarKey: loaderData.avatarKey,
    displayName: state.displayName.trim(),
    bio: state.bio,
    textColor: state.textColor,
  };
  const previewBlocks = {
    type: "blocks" as const,
    // A picked file has no key yet; the preview shows it by id.
    blocks: state.blocks
      .filter(isDrawable)
      .map((block) => keyedBlock(storedBlock(block), (id) => (images.picked[id] ? "" : loaderData.images[id]?.key))),
  };
  const imageSrcs = Object.fromEntries(Object.entries(images.picked).map(([id, { url }]) => [id, url]));
  const theme = THEMES[loaderData.theme.themeKey];
  // Only against the plain page color. Over a background image the preview is the judge.
  const hardToRead =
    !loaderData.theme.settings.background && state.textColor !== undefined && contrast(state.textColor, theme.background) < 3;
  const previewSns = {
    type: "sns" as const,
    accounts: state.sns.filter((a) => a.url),
  };

  return (
    <Form method="post" encType="multipart/form-data" noValidate className="flex flex-col gap-6">
      <input type="hidden" name="payload" value={JSON.stringify(draft)} />
      <ImageUploads picked={images.picked} field={imageField} />

      <PageHeader title="ページ" dirty={dirty} saving={saving} disabled={avatar.resizing || images.resizing} />

      <WithPreview
        preview={
          <PreviewFrame
            theme={loaderData.theme}
            sections={[previewProfile, previewBlocks, previewSns]}
            avatarSrc={avatarSrc}
            imageSrcs={imageSrcs}
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Card id="h-profile" title="基本情報">
            <ImagePicker
              id="avatar"
              name="avatar"
              label="アバター画像"
              shape="circle"
              filled={Boolean(shownAvatar)}
              preview={
                shownAvatar ? (
                  <img src={shownAvatar} alt="" width={96} height={96} className="block size-24 object-cover" />
                ) : (
                  <span className="flex size-24 items-center justify-center bg-[#eeeeee] text-4xl font-bold text-[#555555]">{Array.from(state.displayName)[0] ?? ""}</span>
                )
              }
              action={
                pendingFile
                  ? { kind: "remove", onClick: () => avatar.clear() }
                  : loaderData.avatarKey
                    ? { kind: state.removeAvatar ? "undo" : "remove", onClick: () => patch({ removeAvatar: !state.removeAvatar }) }
                    : undefined
              }
              errors={errors.avatar}
              inputRef={avatar.inputRef}
              onPick={onAvatarPick}
            />
            <Field name="displayName" label="表示名" value={state.displayName} onChange={(e) => patch({ displayName: e.target.value })} errors={errors.displayName} />
            <Field name="bio" label="紹介文" multiline value={state.bio} onChange={(e) => patch({ bio: e.target.value })} errors={errors.bio} />
            <ColorField
              label="文字の色"
              name="文字の色"
              color={state.textColor}
              defaultColor={loaderData.theme.settings.background ? "#ffffff" : theme.textDefault}
              warning={hardToRead ? "文字の色が背景に近く、読みにくくなります" : undefined}
              errors={errors.textColor}
              onChange={(textColor) => patch({ textColor })}
            />
          </Card>

          <Card
            id="h-blocks"
            title="コンテンツ"
            action={<AddBlockMenu onAdd={(block) => addRow(block.id, { blocks: [...state.blocks, block] })} />}
          >
            {state.blocks.length === 0 ? <p className="m-0 text-[13px] text-[#666666]">コンテンツはまだありません。</p> : null}
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {state.blocks.map((block, i) => {
                const shared = block.kind === "link" ? withSharedColors(state.blocks, block) : undefined;
                return (
                  <BlockRow
                    key={block.id}
                    block={block}
                    index={i}
                    count={state.blocks.length}
                    expanded={open.has(block.id)}
                    errors={errors}
                    theme={theme}
                    linkLook={(color) => linkLook(color, loaderData.theme.themeKey, loaderData.theme.settings.buttonFill)}
                    image={imageSlot}
                    onChange={(next) => setBlock(i, next)}
                    shareColors={shared && (() => patch({ blocks: shared }))}
                    onMove={(to) => moveBlock(i, to)}
                    onToggle={() => toggleRow(block.id)}
                    onRemove={() => removeBlock(i)}
                  />
                );
              })}
            </ol>
          </Card>

          <Card
            id="h-sns"
            title="SNS"
            action={
              <button
                type="button"
                data-add="sns"
                aria-label="SNS を追加"
                title="追加"
                className={`${iconButton} text-[#333333]`}
                onClick={() => {
                  const id = crypto.randomUUID();
                  addRow(id, { sns: [...state.sns, { id, platform: SNS_PLATFORMS[0], url: "" }] });
                }}
              >
                <Icon d={PLUS} />
              </button>
            }
          >
            {state.sns.length === 0 ? <p className="m-0 text-[13px] text-[#666666]">SNS アカウントはまだありません。</p> : null}
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {state.sns.map((account, i) => (
                <ListRow
                  key={account.id}
                  id={account.id}
                  name={`${snsLabel(account.platform)}（SNS ${i + 1}）`}
                  leading={
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eeeeee] [&_svg]:h-4 [&_svg]:w-4">
                      <SnsIcon platform={account.platform} />
                    </span>
                  }
                  title={snsLabel(account.platform)}
                  subtitle={rowSubtitle(account.url, account.openInBrowser)}
                  expanded={open.has(account.id)}
                  index={i}
                  count={state.sns.length}
                  onMove={(to) => moveSns(i, to)}
                  onToggle={() => toggleRow(account.id)}
                  onRemove={() => removeRow(account.id, "sns", { sns: state.sns.filter((_, j) => j !== i) })}
                >
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`sns.${i}.platform`} className="text-[13px] font-semibold">
                      サービス
                    </label>
                    <select id={`sns.${i}.platform`} className={inputClass} value={account.platform} onChange={(e) => setSns(i, { platform: SnsPlatform.parse(e.target.value) })}>
                      {SNS_PLATFORMS.map((p) => (
                        <option key={p} value={p}>
                          {snsLabel(p)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Field name={`sns.${i}.url`} label="URL" type="url" placeholder="https://" value={account.url} onChange={(e) => setSns(i, { url: e.target.value })} errors={errors[`sns.${i}.url`]} />
                  <OpenInBrowserField name={`sns.${i}.openInBrowser`} checked={account.openInBrowser} onChange={(openInBrowser) => setSns(i, { openInBrowser })} />
                </ListRow>
              ))}
            </ol>
          </Card>
        </div>
      </WithPreview>
    </Form>
  );
}
