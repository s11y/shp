import { Button, Card, EmptyState, FieldError, Icon, IconButton, ICONS, Rows, SelectField, TextArea, TextField } from "@shp/ui";
import { eq } from "drizzle-orm";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Form, useFetcher, useLocation, useNavigation } from "react-router";
import { z } from "zod";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, getFeeds, getHomePage, getThemeSettings, saveHome, savePageSections, type FeedRecord } from "../../src/db/repo";
import { studios } from "../../src/db/schema";
import { feedArticle } from "../../src/domain/feed";
import { pagePath } from "../../src/domain/handle";
import { timeZoneName, wallClock } from "../../src/domain/schedule";
import { COVER_ID, Entry, SNS_PLATFORMS, Sections, SnsPlatform, editorImages, feedUrls, pageImageKeys, withoutBlock, withoutEntry, type Section } from "../../src/domain/section";
import { DEFAULT_THEME } from "../../src/domain/theme";
import { findFeed } from "../../src/feed/fetch";
import { checkImage, deleteImage, putImage, type CheckedImage, type ImageKind } from "../../src/storage/r2";
import { ImagePicker, ImageUploads, useImagePick, useImagePicks, type ImageSlot } from "../admin/image-picker";
import { allRows, groupOf, moveIntoGroup, moveOutOfGroup, replaceBlock, stepBlock, swapped } from "../admin/block-moves";
import {
  AddBlockMenu,
  blockName,
  BlockRow,
  blockUploads,
  DraftBlock,
  editorBlock,
  GROUP_ICON,
  imageField,
  drawableBlocks,
  keyedBlock,
  storedBlock,
  withSharedColors,
  type EditorBlock,
  type EditorBlockOf,
} from "../admin/blocks";
import { CoverCard, DraftCover, storedCover } from "../admin/cover-card";
import { ColorField } from "@shp/ui/color-field";
import { DesignTab, useDesign } from "../admin/design-tab";
import { rejected, saved, useFlash, type FieldErrors } from "@shp/ui/flash";
import { LeaveGuard } from "../admin/leave-guard";
import { ListRow, useFocusAfterRender, type Removal } from "../admin/list-row";
import { OpenInBrowserField, rowSubtitle } from "../admin/open-in-browser";
import { isDesignField, readThemeForm } from "../admin/theme-form";
import { PageHeader } from "../admin/page-header";
import { PreviewFrame, WithPreview } from "../components/preview";
import { resizeAvatar, resizeBlockImage, resizeCover } from "../lib/resize-image";
import { SnsIcon, snsLabel } from "../storefront/icons";
import { mediaPath } from "../storefront/media";
import { addressTitle } from "../storefront/meta";
import { PickedImageSrcs } from "../themes/block-img";
import { FeedArticles } from "../themes/feed";
import { THEMES } from "../themes";
import { contrast } from "../themes/color";
import { linkLook } from "../themes/page-vars";
import type { Route } from "./+types/admin._index";

type SnsRow = { platform: SnsPlatform; url: string; openInBrowser?: boolean };
type EditorState = { cover?: DraftCover; displayName: string; bio: string; textColor?: string; pageTitle?: string; blocks: EditorBlock[]; sns: SnsRow[]; removeAvatar: boolean };

// Loose shape only. The domain schemas (Sections) do the real validation.
const Payload = z.object({
  cover: DraftCover.optional(),
  displayName: z.string(),
  bio: z.string(),
  textColor: z.string().optional(),
  pageTitle: z.string().optional(),
  blocks: z.array(DraftBlock),
  sns: z.array(z.object({ platform: SnsPlatform, url: z.string(), openInBrowser: z.boolean().optional() })),
  removeAvatar: z.boolean(),
});

// Section paths ([1, "blocks", 2, "slides", 0, "url"]) become the field names the form uses ("blocks.2.slides.0.url").
function fieldName(path: PropertyKey[]): string {
  const [section, ...rest] = path as [number, ...(string | number)[]];
  if (section === 0 || section === 1) return rest.join(".");
  return `sns.${rest[1]}.${rest[2]}`;
}

const FEED_ERRORS = {
  unreachable: "ページを開けませんでした。URL を確かめるか、時間をおいて保存してください",
  none: "このページからは新着記事（RSS）を読み取れません",
};

// Stands in for the key of an image that is not uploaded yet, while the rest is validated.
const PENDING_KEY = "blocks/00000000-0000-0000-0000-000000000000.png";

function toSections(state: EditorState, avatarKey: string | null, keyOf: (id: string) => string | undefined): unknown[] {
  const coverKey = keyOf(COVER_ID);
  return [
    {
      type: "profile",
      avatarKey,
      cover: state.cover && coverKey !== undefined ? { image: { key: coverKey }, ...storedCover(state.cover, state.blocks) } : undefined,
      displayName: state.displayName.trim(),
      bio: state.bio,
      textColor: state.textColor,
      pageTitle: state.pageTitle?.trim() || undefined,
    },
    { type: "blocks", blocks: state.blocks.map((block) => keyedBlock(storedBlock(block), keyOf)) },
    { type: "sns", accounts: state.sns.map((a) => ({ ...a, url: a.url.trim() })) },
  ];
}

function pick<T extends Section["type"]>(sections: Section[], type: T): Extract<Section, { type: T }> | undefined {
  return sections.find((s): s is Extract<Section, { type: T }> => s.type === type);
}

async function loadStudio(request: Request, env: Env) {
  const { studioId, address } = await requirePermission(request, env, "editSite");
  return { studioId, pageUrl: new URL(pagePath(address), request.url), db: createDb(env.DB) };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { studioId, pageUrl, db } = await loadStudio(request, context.cloudflare.env);
  const [[studio], page, theme, feeds] = await Promise.all([
    db.select({ timeZone: studios.timezone }).from(studios).where(eq(studios.id, studioId)),
    getHomePage(db, studioId),
    getThemeSettings(db, studioId),
    getFeeds(db, studioId),
  ]);
  const sections = page?.sections ?? [];
  const profile = pick(sections, "profile");
  const blocks = pick(sections, "blocks")?.blocks ?? [];
  return {
    avatarKey: profile?.avatarKey ?? null,
    // The stored image of each id that has one.
    images: Object.fromEntries(editorImages(sections)),
    initial: {
      cover: profile?.cover && { text: profile.cover.text ?? "", linkId: profile.cover.linkId },
      displayName: profile?.displayName ?? "",
      bio: profile?.bio ?? "",
      textColor: profile?.textColor,
      pageTitle: profile?.pageTitle,
      blocks: blocks.map(editorBlock),
      sns: pick(sections, "sns")?.accounts ?? [],
      removeAvatar: false,
    } satisfies EditorState,
    feeds: Object.fromEntries(feeds.map(({ url, items }) => [url, items.map((item) => feedArticle(item, studio!.timeZone))])),
    addressTitle: addressTitle(pageUrl),
    // Read here: the browser's clock and names may differ from what the server drew.
    clock: { now: wallClock(Date.now(), studio!.timeZone), zoneName: timeZoneName(studio!.timeZone) },
    theme: theme ? { themeKey: theme.themeKey, settings: theme.settings } : DEFAULT_THEME,
  };
}

// Takes one entry off the public page. What else is being edited is not sent, and stays unsaved.
async function removeEntry(request: Request, env: Env, entry: Entry) {
  const { studioId, pageUrl, db } = await loadStudio(request, env);
  const page = await getHomePage(db, studioId);
  if (!page) return rejected({ form: ["公開ページが見つかりません"] });
  const sections = withoutEntry(page.sections, entry);
  await savePageSections(db, studioId, "", sections);
  await purgePublicPage(pageUrl);
  const used = new Set(pageImageKeys(sections));
  await Promise.all(pageImageKeys(page.sections).filter((key) => !used.has(key)).map((key) => deleteImage(env.MEDIA, key)));
  return { ...saved(), flash: { kind: "success" as const, text: "削除しました" } };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { studioId, pageUrl, db } = await loadStudio(request, env);
  const form = await request.formData();
  const entry = form.get("remove");
  if (typeof entry === "string") return removeEntry(request, env, Entry.parse(JSON.parse(entry)));

  let payload: z.infer<typeof Payload>;
  try {
    payload = Payload.parse(JSON.parse(String(form.get("payload"))));
  } catch {
    return rejected({ form: ["フォームの内容を読み取れませんでした。ページを再読み込みしてください"] });
  }

  const [page, savedTheme] = await Promise.all([getHomePage(db, studioId), getThemeSettings(db, studioId)]);
  if (!page) return rejected({ form: ["公開ページが見つかりません"] });
  // Current keys come from the database, never from the client.
  const currentKey = pick(page.sections, "profile")?.avatarKey ?? null;
  const currentImages = new Map(editorImages(page.sections).map(([id, image]) => [id, image.key]));

  const currentTheme = savedTheme ?? DEFAULT_THEME;
  const currentBackground = currentTheme.settings.background;

  const { theme, errors } = readThemeForm(form, currentTheme);
  const checkUpload = async (field: string, errorKey: string): Promise<CheckedImage | null> => {
    const file = form.get(field);
    if (!(file instanceof File) || file.size === 0) return null;
    const checked = await checkImage(file);
    if (checked.ok) return checked;
    errors[errorKey] = [checked.error];
    return null;
  };
  const background = await checkUpload("background", "background");
  const avatar = await checkUpload("avatar", "avatar");
  const uploads: { id: string; image: CheckedImage }[] = [];
  const expected = [
    ...(payload.cover ? [{ id: COVER_ID, errorKey: "cover.image", required: true }] : []),
    ...payload.blocks.flatMap((block, i) => blockUploads(block).map(({ id, path, required }) => ({ id, errorKey: `blocks.${i}.${path}`, required }))),
  ];
  for (const { id, errorKey, required } of expected) {
    const image = await checkUpload(imageField(id), errorKey);
    if (image) uploads.push({ id, image });
    else if (required && !currentImages.has(id)) errors[errorKey] ??= ["画像を選んでください"];
  }

  const clearsAvatar = payload.removeAvatar && !avatar;
  const draftKey = clearsAvatar ? null : currentKey;
  const parsed = Sections.safeParse(toSections(payload, draftKey, (id) => currentImages.get(id) ?? PENDING_KEY));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) (errors[fieldName(issue.path)] ??= []).push(issue.message);
  }
  if (!parsed.success || !theme || Object.keys(errors).length > 0) return { ...rejected(errors), values: payload };

  // Only what is new is read, so that a site that is down does not hold up any other change.
  const usedUrls = new Set(feedUrls(parsed.data));
  const feeds: FeedRecord[] = (await getFeeds(db, studioId)).filter(({ url }) => usedUrls.has(url));
  const newUrls = [...usedUrls].filter((url) => !feeds.some((feed) => feed.url === url));
  const found = new Map(await Promise.all(newUrls.map(async (url) => [url, await findFeed(url)] as const)));
  for (const [url, feed] of found) {
    if (typeof feed === "object") feeds.push({ url, ...feed, checkedAt: Date.now() });
    else
      pick(parsed.data, "blocks")!.blocks.forEach((block, i) => {
        if (block.kind === "feed" && block.url === url) errors[`blocks.${i}.url`] = [FEED_ERRORS[feed]];
      });
  }
  if (Object.keys(errors).length > 0) return { ...rejected(errors), values: payload };

  const bucket = env.MEDIA;
  const added: string[] = [];
  const upload = async (kind: ImageKind, image: CheckedImage) => {
    const key = await putImage(bucket, kind, image);
    added.push(key);
    return key;
  };
  let sections: Section[];
  let backgroundKey: string | undefined;
  try {
    const avatarKey = avatar ? await upload("avatars", avatar) : draftKey;
    const imageKeys = new Map(currentImages);
    for (const { id, image } of uploads) imageKeys.set(id, await upload("blocks", image));
    sections = Sections.parse(toSections(payload, avatarKey, (id) => imageKeys.get(id)));
    backgroundKey = background ? await upload("backgrounds", background) : form.has("removeBackground") ? undefined : currentBackground?.key;
    const { themeKey, dim, ...choices } = theme;
    await saveHome(db, studioId, {
      sections,
      feeds,
      theme: { themeKey, settings: { background: backgroundKey ? { key: backgroundKey, dim } : undefined, ...choices } },
    });
  } catch (error) {
    await Promise.all(added.map((key) => deleteImage(bucket, key)));
    throw error;
  }

  // Purges the cache of this request's origin only. If the public page is also served from
  // another origin (custom domain plus workers.dev), that copy stays until its 60 s TTL ends.
  await purgePublicPage(pageUrl);
  // Replaced, removed, or gone with their block. Last, so that neither the saved page nor the cached one
  // points at a deleted object.
  const used = new Set([...pageImageKeys(sections), backgroundKey]);
  const before = [...pageImageKeys(page.sections), ...(currentBackground ? [currentBackground.key] : [])];
  await Promise.all(before.filter((key) => !used.has(key)).map((key) => deleteImage(bucket, key)));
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
      s.cover && storedCover(s.cover, s.blocks),
      s.displayName.trim(),
      s.bio,
      s.textColor,
      s.pageTitle?.trim() || undefined,
      s.removeAvatar,
      s.blocks.map(storedBlock),
      s.sns.map((a) => [a.platform, a.url.trim(), a.openInBrowser]),
    ],
    sortKeys,
  );

const hasErrorsFor = (errors: FieldErrors, prefix: string) => Object.keys(errors).some((key) => key.startsWith(prefix));

function erroredRows(state: Editing, errors: FieldErrors): string[] {
  return [
    ...state.blocks.flatMap((block, i) => {
      const flagged = (path: string) => hasErrorsFor(errors, `${path}.`);
      if (block.kind !== "group") return flagged(`blocks.${i}`) ? [block.id] : [];
      // An error of a link is in the link's own row, and one of the links as a whole is always in sight.
      const own = Object.keys(errors).some((key) => key.startsWith(`blocks.${i}.`) && !key.startsWith(`blocks.${i}.links`));
      return [...(own ? [block.id] : []), ...block.links.filter((_, j) => flagged(`blocks.${i}.links.${j}`)).map(({ id }) => id)];
    }),
    ...state.sns.filter((_, i) => hasErrorsFor(errors, `sns.${i}.`)).map((a) => a.id),
  ];
}

const rowSelector = (id: string, inner: string) => `[data-row="${CSS.escape(id)}"] ${inner}`;
// The first input of an open row, or what a row without one starts with.
const FIRST_FIELD = ":is(input:not([type=file]), textarea, [data-first])";

type Tab = "content" | "design";
const TABS: { tab: Tab; label: string }[] = [
  { tab: "content", label: "内容" },
  { tab: "design", label: "デザイン" },
];
const tabOf = (field: string): Tab => (isDesignField(field) ? "design" : "content");
const hasErrorsOn = (errors: FieldErrors, tab: Tab) => Object.keys(errors).some((field) => tabOf(field) === tab);
// Where a failed save leaves the operator: on this tab if it has an error, else on the one that does.
function tabToFix(errors: FieldErrors, current: Tab): Tab {
  if (hasErrorsOn(errors, current)) return current;
  return TABS.find(({ tab }) => hasErrorsOn(errors, tab))?.tab ?? current;
}

function Tabs({ current, errors, onChange }: { current: Tab; errors: FieldErrors; onChange: (tab: Tab) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    // Two tabs, so either arrow leads to the other one.
    const next = TABS.find(({ tab }) => tab !== current)!.tab;
    onChange(next);
    document.getElementById(`tab-${next}`)!.focus();
  };
  return (
    <div role="tablist" aria-label="編集する対象" onKeyDown={onKeyDown} className="flex gap-4 sm:gap-6">
      {TABS.map(({ tab, label }) => (
        <Button
          variant="bare"
          key={tab}
          id={`tab-${tab}`}
          role="tab"
          aria-selected={tab === current}
          aria-controls={`panel-${tab}`}
          tabIndex={tab === current ? 0 : -1}
          onClick={() => onChange(tab)}
          className={`relative min-h-10 border-b-[3px] text-lg font-bold ${tab === current ? "border-ink" : "border-transparent text-muted hover:text-ink"}`}
        >
          {label}
          {hasErrorsOn(errors, tab) ? (
            <span className="absolute top-1.5 -right-2.5 size-2 rounded-full bg-bad-edge">
              <span className="sr-only">（エラーあり）</span>
            </span>
          ) : null}
        </Button>
      ))}
    </div>
  );
}

export default function AdminIndex({ loaderData, actionData }: Route.ComponentProps) {
  const [state, setState] = useState<Editing>(() => startEditing((actionData && "values" in actionData ? actionData.values : null) ?? loaderData.initial));
  const avatar = useImagePick(resizeAvatar);
  const pendingFile = avatar.picked;
  const images = useImagePicks((file, id) => (id === COVER_ID ? resizeCover(file) : resizeBlockImage(file)));
  const imageSlot = (id: string): ImageSlot => ({
    picked: images.picked[id],
    stored: loaderData.images[id],
    pick: (file) => void images.pick(id, file),
    unpick: () => images.unpick(id),
  });
  const errors: FieldErrors = actionData?.errors ?? {};
  const [open, setOpen] = useState<Set<string>>(() => new Set(erroredRows(state, errors)));
  const design = useDesign(loaderData.theme);
  const startsOnDesign = new URLSearchParams(useLocation().search).get("tab") === "design";
  const [tab, setTab] = useState<Tab>(() => tabToFix(errors, startsOnDesign ? "design" : "content"));
  const navigation = useNavigation();
  const saving = navigation.state !== "idle";
  useFlash(actionData?.flash);
  const remover = useFetcher<typeof action>();
  useFlash(remover.data?.flash);
  const removing = remover.state !== "idle";
  // The row that leaves the editor once the server has removed what it shows.
  const leaving = useRef<() => void>(null);
  // The rows of `loaderData.initial.sns`, in its order.
  const [storedSns, setStoredSns] = useState(() => state.sns.map(({ id }) => id));
  const sentSns = useRef(storedSns);

  const patch = (next: Partial<Editing>) => setState((s) => ({ ...s, ...next }));
  const setRowOpen = (id: string, expanded: boolean) =>
    setOpen((current) => {
      const next = new Set(current);
      if (expanded) next.add(id);
      else next.delete(id);
      return next;
    });

  // A save result opens the tab and the rows it flagged, and drops the files that were just stored.
  useEffect(() => {
    if (!actionData) return;
    const flagged = erroredRows(state, errors);
    setOpen((current) => (flagged.every((id) => current.has(id)) ? current : new Set([...current, ...flagged])));
    setTab((current) => tabToFix(errors, current));
    if (actionData.ok) {
      setStoredSns(sentSns.current);
      avatar.clear();
      design.settle();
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
  const addBlock = (block: EditorBlock) => addRow(block.id, { blocks: [...state.blocks, block] });
  const addLink = (group: EditorBlockOf<"group">) => {
    const id = crypto.randomUUID();
    addRow(id, { blocks: replaceBlock(state.blocks, { ...group, links: [...group.links, { kind: "link", id, label: "", url: "" }] }) });
  };
  const addSns = () => {
    const id = crypto.randomUUID();
    addRow(id, { sns: [...state.sns, { id, platform: SNS_PLATFORMS[0], url: "" }] });
  };
  const removal = (entry: Entry | null, drop: () => void): Removal => ({
    stored: entry !== null,
    disabled: saving || removing,
    onConfirm: () => {
      if (!entry) return drop();
      leaving.current = drop;
      void remover.submit({ remove: JSON.stringify(entry) }, { method: "post" });
    },
  });
  // Before the browser paints, as `loaderData` has lost the entry by now.
  useLayoutEffect(() => {
    if (removing) return;
    if (remover.data?.ok) leaving.current?.();
    leaving.current = null;
  }, [removing]);

  // Absent where there is no way further.
  const stepTo = (id: string, dir: "up" | "down") => {
    const blocks = stepBlock(state.blocks, id, dir);
    return blocks && (() => {
      focusAfterRender(moveSelectors(id, dir));
      patch({ blocks });
    });
  };
  // The ways into and out of a group from a link's menu, however far it is.
  const linkMoves = (id: string) => {
    const from = groupOf(state.blocks, id);
    const moveTo = (blocks: EditorBlock[]) => () => {
      focusAfterRender([rowSelector(id, "[data-edit]")]);
      setRowOpen(id, false);
      patch({ blocks });
    };
    return [
      ...state.blocks.flatMap((block, i) =>
        block.kind === "group" && block !== from
          ? [{ id: `into-${block.id}`, label: `${blockName(block, `${i + 1}`)}に入れる`, icon: GROUP_ICON, onSelect: moveTo(moveIntoGroup(state.blocks, id, block.id)) }]
          : [],
      ),
      ...(from ? [{ id: "out", label: "グループから出す", icon: "M13 4H4v16h9M10 12h11M17 8l4 4-4 4", onSelect: moveTo(moveOutOfGroup(state.blocks, id)) }] : []),
    ];
  };
  const moveSns = (from: number, to: number) => {
    focusAfterRender(moveSelectors(state.sns[from]!.id, to < from ? "up" : "down"));
    patch({ sns: swapped(state.sns, from, to) });
  };
  const blockRemoval = (block: EditorBlock): Removal => {
    const group = groupOf(state.blocks, block.id);
    const kept = block.kind === "group" ? block.links : [];
    const stored = allRows(loaderData.initial.blocks).some(({ id }) => id === block.id);
    return {
      ...removal(stored ? { block: block.id } : null, () => {
        if (block.kind !== "group") blockUploads(block).forEach(({ id }) => images.unpick(id));
        focusAfterRender([...kept.slice(0, 1).map(({ id }) => rowSelector(id, "[data-edit]")), ...(group ? [`[data-add-link="${CSS.escape(group.id)}"]`] : []), '[data-add="blocks"]']);
        setRowOpen(block.id, false);
        // The server drops a group with its last link.
        const emptied = (b: EditorBlock) => stored && b.id === group?.id && b.kind === "group" && b.links.length === 0;
        setState((s) => ({ ...s, blocks: withoutBlock(s.blocks, block.id).filter((b) => !emptied(b)) }));
      }),
      note: kept.length > 0 ? "中のリンクは消えずに、一覧に戻ります。" : undefined,
    };
  };
  const snsRemoval = (id: string) => {
    // As it is stored, whatever has been typed into the row since.
    const account = loaderData.initial.sns[storedSns.indexOf(id)];
    return removal(account ? { sns: { platform: account.platform, url: account.url } } : null, () => {
      setStoredSns((ids) => ids.filter((stored) => stored !== id));
      focusAfterRender(['[data-add="sns"]']);
      setRowOpen(id, false);
      setState((s) => ({ ...s, sns: s.sns.filter((row) => row.id !== id) }));
    });
  };
  const setSns = (i: number, change: Partial<SnsRow>) =>
    patch({ sns: state.sns.map((a, j) => (j === i ? { ...a, ...change } : a)) });

  const onAvatarPick = async (file: File | undefined) => {
    await avatar.pick(file);
    if (file) patch({ removeAvatar: false });
  };

  const draft: EditorState = { ...state, sns: state.sns.map(({ id, ...account }) => account) };
  const dirty = design.dirty || pendingFile !== null || Object.keys(images.picked).length > 0 || fingerprint(state) !== fingerprint(startEditing(loaderData.initial));

  const avatarSrc = pendingFile?.url ?? (state.removeAvatar ? null : undefined);
  const shownAvatar = avatarSrc !== undefined ? avatarSrc : loaderData.avatarKey ? mediaPath(loaderData.avatarKey) : null;
  // A picked file has no key yet; the preview shows it by id.
  const previewKeyOf = (id: string) => (images.picked[id] ? "" : loaderData.images[id]?.key);
  const coverKey = previewKeyOf(COVER_ID);
  const previewProfile = {
    type: "profile" as const,
    avatarKey: loaderData.avatarKey,
    cover: state.cover && coverKey !== undefined ? { image: { key: coverKey }, ...storedCover(state.cover, state.blocks) } : undefined,
    displayName: state.displayName.trim(),
    bio: state.bio,
    textColor: state.textColor,
  };
  const previewBlocks = {
    type: "blocks" as const,
    blocks: drawableBlocks(state.blocks).map((block) => keyedBlock(storedBlock(block), previewKeyOf)),
  };
  const imageSrcs = Object.fromEntries(Object.entries(images.picked).map(([id, { url }]) => [id, url]));
  const theme = THEMES[design.theme.themeKey];
  // Only against the plain page color. Over a background image the preview is the judge.
  const hardToRead =
    !design.background && state.textColor !== undefined && contrast(state.textColor, theme.background) < 3;
  const previewSns = {
    type: "sns" as const,
    accounts: state.sns.filter((a) => a.url),
  };
  const previewSections = [previewProfile, previewBlocks, previewSns];

  const blockRow = (block: EditorBlock, path: string, number: string) => {
    const shared = block.kind === "link" ? withSharedColors(state.blocks, block) : undefined;
    return (
      <BlockRow
        key={block.id}
        block={block}
        path={path}
        number={number}
        expanded={open.has(block.id)}
        errors={errors}
        theme={theme}
        clock={loaderData.clock}
        linkLook={(color) => linkLook(color, design.theme.themeKey, design.theme.settings.buttonFill)}
        image={imageSlot}
        onChange={(next) => patch({ blocks: replaceBlock(state.blocks, next) })}
        shareColors={shared && (() => patch({ blocks: shared }))}
        moves={block.kind === "link" ? linkMoves(block.id) : undefined}
        onUp={stepTo(block.id, "up")}
        onDown={stepTo(block.id, "down")}
        onToggle={() => toggleRow(block.id)}
        removal={blockRemoval(block)}
      />
    );
  };

  return (
    <Form method="post" encType="multipart/form-data" noValidate className="flex flex-col gap-6" onSubmit={() => { sentSns.current = state.sns.map(({ id }) => id); }}>
      <LeaveGuard dirty={dirty} />
      <input type="hidden" name="payload" value={JSON.stringify(draft)} />
      <ImageUploads picked={images.picked} field={imageField} />

      <PageHeader dirty={dirty} saving={saving} disabled={removing || avatar.resizing || images.resizing || design.resizing}>
        <h1 className="sr-only">編集</h1>
        <Tabs current={tab} errors={errors} onChange={setTab} />
      </PageHeader>

      <WithPreview
        preview={
          <PreviewFrame
            theme={design.theme}
            background={design.background}
            sections={previewSections}
            avatarSrc={avatarSrc}
            imageSrcs={imageSrcs}
            feeds={loaderData.feeds}
          />
        }
      >
        <div role="tabpanel" id="panel-design" aria-labelledby="tab-design" hidden={tab !== "design"}>
          <PickedImageSrcs value={imageSrcs}>
            <FeedArticles value={loaderData.feeds}>
              <DesignTab design={design} sections={previewSections} avatarSrc={avatarSrc} visible={tab === "design"} errors={errors} />
            </FeedArticles>
          </PickedImageSrcs>
        </div>
        <div role="tabpanel" id="panel-content" aria-labelledby="tab-content" hidden={tab !== "content"} className="flex flex-col gap-4">
          <CoverCard
            cover={state.cover}
            saved={loaderData.initial.cover}
            blocks={state.blocks}
            slot={imageSlot(COVER_ID)}
            errors={errors}
            onChange={(cover) => patch({ cover })}
          />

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
                  <span className="flex size-24 items-center justify-center bg-fill text-4xl font-bold text-soft">{Array.from(state.displayName)[0] ?? ""}</span>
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
            <TextField name="displayName" label="表示名" value={state.displayName} onChange={(e) => patch({ displayName: e.target.value })} errors={errors.displayName} />
            <TextArea name="bio" label="紹介文" value={state.bio} onChange={(e) => patch({ bio: e.target.value })} errors={errors.bio} />
            <ColorField
              label="文字の色"
              name="文字の色"
              color={state.textColor}
              defaultColor={design.background ? "#ffffff" : theme.textDefault}
              warning={hardToRead ? "文字の色が背景に近く、読みにくくなります" : undefined}
              errors={errors.textColor}
              onChange={(textColor) => patch({ textColor })}
            />
            <TextField
              name="pageTitle"
              label="ページタイトル"
              placeholder={state.displayName.trim() || loaderData.addressTitle}
              value={state.pageTitle ?? ""}
              onChange={(e) => patch({ pageTitle: e.target.value })}
              errors={errors.pageTitle}
            />
          </Card>

          <Card
            id="h-blocks"
            title="コンテンツ"
            action={state.blocks.length > 0 && <AddBlockMenu onAdd={addBlock} />}
          >
            {state.blocks.length === 0 ? (
              <EmptyState icon={ICONS.blocks} title="コンテンツはまだありません" action={<AddBlockMenu first onAdd={addBlock} />} />
            ) : (
              <Rows ordered>
                {state.blocks.flatMap((block, i) => [
                  blockRow(block, `blocks.${i}`, `${i + 1}`),
                  block.kind === "group" ? (
                    <li key={`${block.id}-links`} className="ml-5 flex list-none flex-col items-start gap-2 border-l-2 border-line pl-3 *:self-stretch">
                      {block.links.length > 0 ? <Rows ordered>{block.links.map((link, j) => blockRow(link, `blocks.${i}.links.${j}`, `${i + 1}-${j + 1}`))}</Rows> : null}
                      <Button data-add-link={block.id} className="self-start!" aria-label={`${blockName(block, `${i + 1}`)}にリンクを追加`} onClick={() => addLink(block)}>
                        <Icon d={ICONS.plus} />
                        リンクを追加
                      </Button>
                      <FieldError errors={errors[`blocks.${i}.links`]} />
                    </li>
                  ) : null,
                ])}
              </Rows>
            )}
          </Card>

          <Card
            id="h-sns"
            title="SNS"
            action={state.sns.length > 0 && <IconButton icon={ICONS.plus} data-add="sns" label="SNS を追加" title="追加" onClick={addSns} />}
          >
            {state.sns.length === 0 ? (
              <EmptyState
                icon={ICONS.people}
                title="SNS アカウントはまだありません"
                action={<Button data-add="sns" onClick={addSns}><Icon d={ICONS.plus} />SNS を追加</Button>}
              />
            ) : (
              <Rows ordered>
                {state.sns.map((account, i) => (
                  <ListRow
                    key={account.id}
                    id={account.id}
                    name={`${snsLabel(account.platform)}（SNS ${i + 1}）`}
                    leading={
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill [&_svg]:h-4 [&_svg]:w-4">
                        <SnsIcon platform={account.platform} />
                      </span>
                    }
                    title={snsLabel(account.platform)}
                    subtitle={rowSubtitle(account.url, account.openInBrowser)}
                    expanded={open.has(account.id)}
                    onUp={i > 0 ? () => moveSns(i, i - 1) : undefined}
                    onDown={i < state.sns.length - 1 ? () => moveSns(i, i + 1) : undefined}
                    onToggle={() => toggleRow(account.id)}
                    removal={snsRemoval(account.id)}
                  >
                    <SelectField name={`sns.${i}.platform`} label="サービス" value={account.platform} onChange={(e) => setSns(i, { platform: SnsPlatform.parse(e.target.value) })}>
                      {SNS_PLATFORMS.map((p) => (
                        <option key={p} value={p}>
                          {snsLabel(p)}
                        </option>
                      ))}
                    </SelectField>
                    <TextField name={`sns.${i}.url`} label="URL" type="url" placeholder="https://" value={account.url} onChange={(e) => setSns(i, { url: e.target.value })} errors={errors[`sns.${i}.url`]} />
                    <OpenInBrowserField name={`sns.${i}.openInBrowser`} checked={account.openInBrowser} onChange={(openInBrowser) => setSns(i, { openInBrowser })} />
                  </ListRow>
                ))}
              </Rows>
            )}
          </Card>
        </div>
      </WithPreview>
    </Form>
  );
}
