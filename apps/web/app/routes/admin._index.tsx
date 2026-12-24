import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Form, useNavigation } from "react-router";
import { z } from "zod";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, getHomePage, getThemeSettings, savePageSections } from "../../src/db/repo";
import { SNS_PLATFORMS, Sections, SnsPlatform, type Section } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { checkImage, deleteImage, putImage } from "../../src/storage/r2";
import { ImagePicker, useImagePick } from "../admin/image-picker";
import { ColorField, LinkColorMark } from "../admin/color-field";
import { rejected, saved, useFlash, type FieldErrors } from "../admin/flash";
import { Icon, iconButton, ListRow, PLUS } from "../admin/list-row";
import { Card, inputClass, PageHeader } from "../admin/ui";
import { Field } from "../components/form";
import { PreviewFrame } from "../components/preview";
import { resizeAvatar } from "../lib/resize-image";
import { SnsIcon, snsLabel } from "../storefront/icons";
import { mediaPath } from "../storefront/media";
import { THEMES } from "../themes";
import { contrast } from "../themes/color";
import type { Route } from "./+types/admin._index";

type LinkRow = { id: string; label: string; url: string; color?: string; openInBrowser?: boolean };
type SnsRow = { platform: SnsPlatform; url: string; openInBrowser?: boolean };
type EditorState = { displayName: string; bio: string; textColor?: string; links: LinkRow[]; sns: SnsRow[]; removeAvatar: boolean };

// Loose shape only. The domain schemas (Sections) do the real validation.
const Payload = z.object({
  displayName: z.string(),
  bio: z.string(),
  textColor: z.string().optional(),
  links: z.array(z.object({ id: z.string(), label: z.string(), url: z.string(), color: z.string().optional(), openInBrowser: z.boolean().optional() })),
  sns: z.array(z.object({ platform: SnsPlatform, url: z.string(), openInBrowser: z.boolean().optional() })),
  removeAvatar: z.boolean(),
});

// Section paths ([1, "items", 2, "url"]) become the field names the form uses ("links.2.url").
function fieldName(path: PropertyKey[]): string {
  const [section, ...rest] = path as [number, ...(string | number)[]];
  if (section === 0) return String(rest[0]);
  if (section === 1) return `links.${rest[1]}.${rest[2]}`;
  return `sns.${rest[1]}.${rest[2]}`;
}

function toSections(state: EditorState, avatarKey: string | null): unknown[] {
  return [
    { type: "profile", avatarKey, displayName: state.displayName.trim(), bio: state.bio, textColor: state.textColor },
    { type: "links", items: state.links.map((l) => ({ ...l, label: l.label.trim(), url: l.url.trim() })) },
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
  return {
    avatarKey: profile?.avatarKey ?? null,
    initial: {
      displayName: profile?.displayName ?? "",
      bio: profile?.bio ?? "",
      textColor: profile?.textColor,
      links: pick(sections, "links")?.items ?? [],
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
  // The current key comes from the database, never from the client.
  const currentKey = pick(page.sections, "profile")?.avatarKey ?? null;

  const errors: FieldErrors = {};
  const upload = form.get("avatar");
  const file = upload instanceof File && upload.size > 0 ? upload : null;
  const checked = file ? await checkImage(file) : null;
  if (checked && !checked.ok) errors.avatar = [checked.error];

  const clearsAvatar = payload.removeAvatar && !checked;
  const draftKey = clearsAvatar ? null : currentKey;
  const parsed = Sections.safeParse(toSections(payload, draftKey));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) (errors[fieldName(issue.path)] ??= []).push(issue.message);
  }
  if (!parsed.success || Object.keys(errors).length > 0) return { ...rejected(errors), values: payload };

  const bucket = env.MEDIA;
  const newKey = checked?.ok ? await putImage(bucket, "avatars", checked) : null;
  const sections = parsed.data.map((s) => (s.type === "profile" && newKey ? { ...s, avatarKey: newKey } : s));
  try {
    await savePageSections(db, studioId, "", sections);
  } catch (error) {
    await deleteImage(bucket, newKey);
    throw error;
  }
  if (newKey || clearsAvatar) await deleteImage(bucket, currentKey);

  // Purges the cache of this request's origin only. If the public page is also served from
  // another origin (custom domain plus workers.dev), that copy stays until its 60 s TTL ends.
  await purgePublicPage(request.url);
  return saved();
}

type SnsEntry = SnsRow & { id: string };
type Editing = Omit<EditorState, "sns"> & { sns: SnsEntry[] };

const startEditing = (draft: EditorState): Editing => ({ ...draft, sns: draft.sns.map((a, i) => ({ ...a, id: `sns-${i}` })) });

// What the server stores, so that formatting-only differences (trailing spaces) do not count as changes.
const fingerprint = (s: Editing) =>
  JSON.stringify([
    s.displayName.trim(),
    s.bio,
    s.textColor,
    s.removeAvatar,
    s.links.map((l) => [l.id, l.label.trim(), l.url.trim(), l.color, l.openInBrowser]),
    s.sns.map((a) => [a.platform, a.url.trim(), a.openInBrowser]),
  ]);

// Unchecked is stored as absent.
function OpenInBrowserField({ name, checked, onChange }: { name: string; checked?: boolean; onChange: (checked: true | undefined) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold">
      <input
        type="checkbox"
        name={name}
        checked={checked ?? false}
        onChange={(e) => onChange(e.target.checked || undefined)}
        className="size-4 shrink-0 accent-[#111111]"
      />
      外部ブラウザで開く
    </label>
  );
}

// The collapsed row names the setting, so it can be checked without opening every row.
function rowSubtitle(url: string, openInBrowser?: boolean) {
  if (!openInBrowser) return url;
  return (
    <span className="flex items-center gap-1.5">
      <span className="shrink-0 rounded border border-[#d4d4d4] px-1 text-[11px] text-[#555555]">外部で開く</span>
      <span className="truncate">{url}</span>
    </span>
  );
}

const hasErrorsFor = (errors: FieldErrors, prefix: string) => Object.keys(errors).some((key) => key.startsWith(prefix));

function erroredRows(state: Editing, errors: FieldErrors): string[] {
  return [
    ...state.links.filter((_, i) => hasErrorsFor(errors, `links.${i}.`)).map((l) => l.id),
    ...state.sns.filter((_, i) => hasErrorsFor(errors, `sns.${i}.`)).map((a) => a.id),
  ];
}

function move<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

function focusFirst(selectors: string[]) {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && !(el instanceof HTMLButtonElement && el.disabled)) {
      el.focus();
      return;
    }
  }
}

const rowSelector = (id: string, inner: string) => `[data-row="${CSS.escape(id)}"] ${inner}`;

export default function AdminIndex({ loaderData, actionData }: Route.ComponentProps) {
  const [state, setState] = useState<Editing>(() => startEditing((actionData && "values" in actionData ? actionData.values : null) ?? loaderData.initial));
  const avatar = useImagePick(resizeAvatar);
  const pendingFile = avatar.picked;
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

  // A save result opens the rows it flagged and drops the file that was just stored.
  useEffect(() => {
    if (!actionData) return;
    const flagged = erroredRows(state, errors);
    setOpen((current) => (flagged.every((id) => current.has(id)) ? current : new Set([...current, ...flagged])));
    if (actionData.ok) avatar.clear();
  }, [actionData]);

  // Reordering, opening and closing change the DOM under the focused element. Put focus back where the user was.
  const focusAfterRender = useRef<string[] | null>(null);
  useLayoutEffect(() => {
    const selectors = focusAfterRender.current;
    if (!selectors) return;
    focusAfterRender.current = null;
    focusFirst(selectors);
  });

  const moveSelectors = (id: string, dir: "up" | "down") => [
    rowSelector(id, `[data-move="${dir}"]`),
    rowSelector(id, `[data-move="${dir === "up" ? "down" : "up"}"]`),
  ];
  const toggleRow = (id: string) => {
    const expanded = !open.has(id);
    focusAfterRender.current = [rowSelector(id, expanded ? "input" : "[data-edit]")];
    setRowOpen(id, expanded);
  };
  const addRow = (id: string, next: Partial<Editing>) => {
    focusAfterRender.current = [rowSelector(id, "input")];
    setRowOpen(id, true);
    patch(next);
  };
  const removeRow = (id: string, section: "links" | "sns", next: Partial<Editing>) => {
    focusAfterRender.current = [`[data-add="${section}"]`];
    setRowOpen(id, false);
    patch(next);
  };

  const moveLink = (from: number, to: number) => {
    focusAfterRender.current = moveSelectors(state.links[from]!.id, to < from ? "up" : "down");
    patch({ links: move(state.links, from, to) });
  };
  const moveSns = (from: number, to: number) => {
    focusAfterRender.current = moveSelectors(state.sns[from]!.id, to < from ? "up" : "down");
    patch({ sns: move(state.sns, from, to) });
  };
  const setLink = (i: number, change: Partial<LinkRow>) =>
    patch({ links: state.links.map((l, j) => (j === i ? { ...l, ...change } : l)) });
  const setSns = (i: number, change: Partial<SnsRow>) =>
    patch({ sns: state.sns.map((a, j) => (j === i ? { ...a, ...change } : a)) });

  const onAvatarPick = async (file: File | undefined) => {
    await avatar.pick(file);
    if (file) patch({ removeAvatar: false });
  };

  const draft: EditorState = { ...state, sns: state.sns.map(({ id, ...account }) => account) };
  const dirty = pendingFile !== null || fingerprint(state) !== fingerprint(startEditing(loaderData.initial));

  const avatarSrc = pendingFile?.url ?? (state.removeAvatar ? null : undefined);
  const shownAvatar = avatarSrc !== undefined ? avatarSrc : loaderData.avatarKey ? mediaPath(loaderData.avatarKey) : null;
  const previewProfile = {
    type: "profile" as const,
    avatarKey: loaderData.avatarKey,
    displayName: state.displayName || "表示名",
    bio: state.bio,
    textColor: state.textColor,
  };
  const previewLinks = {
    type: "links" as const,
    items: state.links.filter((l) => l.label && l.url),
  };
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

      <PageHeader title="ページ" dirty={dirty} saving={saving} disabled={avatar.resizing} />

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_420px] flex-col gap-4">
          <Card id="h-profile" title="基本情報">
            <ImagePicker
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
              presets={theme.textPresets}
              warning={hardToRead ? "背景に近い色で、読みにくくなります" : undefined}
              errors={errors.textColor}
              onChange={(textColor) => patch({ textColor })}
            />
          </Card>

          <Card
            id="h-links"
            title="リンク"
            action={
              <button
                type="button"
                data-add="links"
                aria-label="リンクを追加"
                title="追加"
                className={`${iconButton} text-[#333333]`}
                onClick={() => {
                  const id = crypto.randomUUID();
                  addRow(id, { links: [...state.links, { id, label: "", url: "" }] });
                }}
              >
                <Icon d={PLUS} />
              </button>
            }
          >
            {state.links.length === 0 ? <p className="m-0 text-[13px] text-[#666666]">リンクはまだありません。</p> : null}
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {state.links.map((link, i) => (
                <ListRow
                  key={link.id}
                  id={link.id}
                  name={link.label || `リンク ${i + 1}`}
                  leading={<LinkColorMark color={link.color ?? theme.linkDefault} />}
                  title={link.label || "（ラベル未入力）"}
                  subtitle={rowSubtitle(link.url, link.openInBrowser)}
                  expanded={open.has(link.id)}
                  index={i}
                  count={state.links.length}
                  onMove={(to) => moveLink(i, to)}
                  onToggle={() => toggleRow(link.id)}
                  onRemove={() => removeRow(link.id, "links", { links: state.links.filter((_, j) => j !== i) })}
                >
                  <Field name={`links.${i}.label`} label="ラベル" value={link.label} onChange={(e) => setLink(i, { label: e.target.value })} errors={errors[`links.${i}.label`]} />
                  <Field name={`links.${i}.url`} label="URL" type="url" placeholder="https://" value={link.url} onChange={(e) => setLink(i, { url: e.target.value })} errors={errors[`links.${i}.url`]} />
                  <ColorField
                    label="色"
                    name={`${link.label || `リンク ${i + 1}`}の色`}
                    color={link.color}
                    defaultColor={theme.linkDefault}
                    presets={theme.colorPresets}
                    errors={errors[`links.${i}.color`]}
                    onChange={(color) => setLink(i, { color })}
                  />
                  <OpenInBrowserField name={`links.${i}.openInBrowser`} checked={link.openInBrowser} onChange={(openInBrowser) => setLink(i, { openInBrowser })} />
                </ListRow>
              ))}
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

        <div className="min-w-0 flex-[1_1_300px] max-w-85">
          <PreviewFrame
            theme={loaderData.theme}
            sections={[previewProfile, previewLinks, previewSns]}
            avatarSrc={avatarSrc}
          />
        </div>
      </div>
    </Form>
  );
}
