import { z } from "zod";
import { EMBED_SERVICE_NAMES, parseEmbed } from "./embed";
import { MAX_FEED_ITEMS } from "./feed";
import { isLinkUrl, isWebUrl } from "./link-url";
import { HexColor } from "./theme";

export const SNS_PLATFORMS = ["x", "instagram", "youtube", "tiktok", "threads", "line"] as const;
export const SnsPlatform = z.enum(SNS_PLATFORMS);
export type SnsPlatform = z.infer<typeof SnsPlatform>;

// What a link can show beside its label, in the order the editor offers them.
export const LINK_ICONS = [
  ...SNS_PLATFORMS,
  "facebook",
  "twitch",
  "discord",
  "spotify",
  "note",
  "github",
  "web",
  "shop",
  "ticket",
  "calendar",
  "mail",
  "phone",
  "map",
  "music",
  "camera",
  "book",
  "gift",
  "heart",
] as const;
export const LinkIcon = z.enum(LINK_ICONS);
export type LinkIcon = z.infer<typeof LinkIcon>;

// z.url() accepts any scheme, including javascript:. These URLs become hrefs.
const HttpUrl = z
  .url({ error: "URL の形式で入力してください", abort: true })
  .refine(isWebUrl, { message: "http(s) の URL のみ指定できます", abort: true });

const LinkUrlError = "URL、電話番号、メールアドレスのいずれかを入力してください";
const LinkUrl = z.url({ error: LinkUrlError, abort: true }).refine(isLinkUrl, { message: LinkUrlError });

// Inside an SNS app's in-app browser, a tap asks for Safari or Chrome (see in-app.ts). Absent is off.
const OpenInBrowser = z.boolean().optional();

const BlockId = z.string().min(1);

// The R2 keys an uploaded image of the content can have (see src/storage/r2.ts).
export const BLOCK_IMAGE_KEY_PATTERN = /^blocks\/[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;

const BlockImageKey = z.string().regex(BLOCK_IMAGE_KEY_PATTERN);

// The photo across the top of the page.
export const Cover = z.object({
  image: z.object({ key: BlockImageKey }),
  text: z.string().min(1).max(100, "キャッチコピーは 100 文字以内で入力してください").optional(),
  // The link block that the photo also shows as its button.
  linkId: BlockId.optional(),
});
export type Cover = z.infer<typeof Cover>;

export const ProfileSection = z.object({
  type: z.literal("profile"),
  avatarKey: z.string().min(1).nullable(),
  cover: Cover.optional(),
  displayName: z.string().max(100, "表示名は 100 文字以内で入力してください"),
  bio: z.string().max(1000, "紹介文は 1000 文字以内で入力してください"),
  // Name, bio and the theme's profile labels. Unset is the theme's own colors.
  textColor: HexColor.optional(),
  // The browser tab, search results and shared links. Unset is the display name.
  pageTitle: z.string().min(1).max(100, "ページタイトルは 100 文字以内で入力してください").optional(),
});

export const IMAGE_LAYOUTS = ["thumb", "card"] as const;
export const ImageLayout = z.enum(IMAGE_LAYOUTS);
export type ImageLayout = z.infer<typeof ImageLayout>;

export const BlockImage = z.object({
  key: BlockImageKey,
  layout: ImageLayout,
});
export type BlockImage = z.infer<typeof BlockImage>;

// Any uploaded image on a block. Only a link's image has a layout.
export type StoredImage = { key: string; layout?: ImageLayout };

// A wall-clock time in the studio's time zone, as DateTimeField gives it.
const WallClockError = "日時を正しく入力してください";
const WallClock = z.iso
  .datetime({ local: true, precision: -1, error: WallClockError, abort: true })
  // `local` still lets a "Z" through.
  .refine((value) => !value.endsWith("Z"), { error: WallClockError, abort: true });

// When a block is on the public page (see schedule.ts). Absent is no limit.
const period = { showFrom: WallClock.optional(), showUntil: WallClock.optional() };

export const LinkBlock = z.object({
  kind: z.literal("link"),
  id: BlockId,
  label: z.string().min(1, "ラベルを入力してください").max(100, "ラベルは 100 文字以内で入力してください"),
  url: LinkUrl,
  // Also shown in the bar that stays at the bottom of the screen. Absent is off.
  pinned: z.boolean().optional(),
  // The button: its fill, or its line when outlined. Unset is the theme's own.
  color: HexColor.optional(),
  // Unset is picked to read on the button.
  textColor: HexColor.optional(),
  openInBrowser: OpenInBrowser,
  icon: LinkIcon.optional(),
  image: BlockImage.optional(),
  ...period,
});

export const HeadingBlock = z.object({
  kind: z.literal("heading"),
  id: BlockId,
  text: z.string().min(1, "見出しを入力してください").max(100, "見出しは 100 文字以内で入力してください"),
  ...period,
});

export const TextBlock = z.object({
  kind: z.literal("text"),
  id: BlockId,
  // Line breaks are part of the text, and the themes keep them.
  text: z.string().min(1, "テキストを入力してください").max(1000, "テキストは 1000 文字以内で入力してください"),
  // Visitors get a button that copies the text, for a message to fill in and send. Absent is off.
  copyable: z.boolean().optional(),
  ...period,
});

// The page the user copied. The player is derived from it when drawn (see embed.ts).
export const EmbedBlock = z.object({
  kind: z.literal("embed"),
  id: BlockId,
  url: HttpUrl.refine((value) => parseEmbed(value) !== null, { message: `${EMBED_SERVICE_NAMES.join("、")} の URL を入力してください` }),
  ...period,
});

export const MAX_SLIDES = 10;

export const Slide = z.object({
  // Clicks on a linked slide count against it, and its image is uploaded under it.
  id: BlockId,
  image: z.object({ key: BlockImageKey }),
  url: HttpUrl.optional(),
  openInBrowser: OpenInBrowser,
});
export type Slide = z.infer<typeof Slide>;

export const SlidesBlock = z.object({
  kind: z.literal("slides"),
  id: BlockId,
  slides: z.array(Slide).min(1, "画像を追加してください").max(MAX_SLIDES, `画像は ${MAX_SLIDES} 枚までです`),
  ...period,
});

export const MAX_GALLERY_PHOTOS = 20;

// Upright photos in two columns. Each is held like a slide.
export const GalleryBlock = z.object({
  kind: z.literal("gallery"),
  id: BlockId,
  slides: z.array(Slide).min(1, "画像を追加してください").max(MAX_GALLERY_PHOTOS, `画像は ${MAX_GALLERY_PHOTOS} 枚までです`),
  ...period,
});

export const MAX_FAQ_ITEMS = 20;

export const FaqItem = z.object({
  id: BlockId,
  question: z.string().min(1, "質問を入力してください").max(200, "質問は 200 文字以内で入力してください"),
  // Line breaks are part of the answer.
  answer: z.string().min(1, "答えを入力してください").max(1000, "答えは 1000 文字以内で入力してください"),
});
export type FaqItem = z.infer<typeof FaqItem>;

export const FaqBlock = z.object({
  kind: z.literal("faq"),
  id: BlockId,
  items: z.array(FaqItem).min(1, "質問を追加してください").max(MAX_FAQ_ITEMS, `質問は ${MAX_FAQ_ITEMS} 問までです`),
  ...period,
});

export const MapBlock = z.object({
  kind: z.literal("map"),
  id: BlockId,
  // What Google is asked for. A URL is not looked up, and a shared one does not say where it leads.
  query: z
    .string()
    .min(1, "住所か店名を入力してください")
    .max(200, "住所か店名は 200 文字以内で入力してください")
    .refine((value) => !value.includes("://"), "URL ではなく、住所か店名を入力してください"),
  // What the page calls the place. Unset is the query itself.
  label: z.string().min(1).max(100, "表示名は 100 文字以内で入力してください").optional(),
  ...period,
});

export const FeedBlock = z.object({
  kind: z.literal("feed"),
  id: BlockId,
  // What the owner typed: a feed, or a page that names its feed. The articles are in the feeds table.
  url: HttpUrl,
  count: z.int().min(1).max(MAX_FEED_ITEMS),
  // The articles' images. Absent is off.
  thumbnails: z.boolean().optional(),
  ...period,
});

// Checked here and not on each block: the editor extends those.
const inOrder = <T extends z.ZodType<{ showFrom?: string; showUntil?: string }>>(block: T) =>
  block.refine(({ showFrom, showUntil }) => !showFrom || !showUntil || showFrom < showUntil, {
    error: "表示終了は表示開始より後にしてください",
    path: ["showUntil"],
  });

export const GROUP_LAYOUTS = ["list", "grid"] as const;
export const GroupLayout = z.enum(GROUP_LAYOUTS);
export type GroupLayout = z.infer<typeof GroupLayout>;

// Links under one title. Each is a link like any other, with a period of its own inside the group's.
export const GroupBlock = z.object({
  kind: z.literal("group"),
  id: BlockId,
  title: z.string().min(1).max(100, "題名は 100 文字以内で入力してください").optional(),
  layout: GroupLayout,
  links: z.array(inOrder(LinkBlock)).min(1, "リンクを追加してください"),
  ...period,
});

export const Block = inOrder(
  z.discriminatedUnion("kind", [LinkBlock, GroupBlock, HeadingBlock, TextBlock, EmbedBlock, SlidesBlock, GalleryBlock, FaqBlock, MapBlock, FeedBlock]),
);
export type Block = z.infer<typeof Block>;
export type BlockKind = Block["kind"];
export type BlockOf<K extends BlockKind> = Extract<Block, { kind: K }>;

export const MAX_PINNED = 3;

// A stored block, or one the editor holds, whose images have no keys.
type AnyBlock = { [K in BlockKind]: { kind: K; id: string; showFrom?: string; showUntil?: string } & (K extends "slides" | "gallery" ? { slides: object[] } : K extends "group" ? { links: object[] } : unknown) }[BlockKind];
type LinkOf<B> = Extract<B, { kind: "link" }>;
type SlideOf<B> = Extract<B, { kind: "slides" | "gallery" }> extends { slides: (infer S)[] } ? S : never;

// Every link button among the blocks, in the order it is shown, with its path.
const linkEntries = <B extends AnyBlock>(blocks: B[]): [path: (string | number)[], link: LinkOf<B>][] =>
  blocks.flatMap((block, i): [(string | number)[], LinkOf<B>][] => {
    if (block.kind === "link") return [[[i], block as LinkOf<B>]];
    return block.kind === "group" ? (block.links as LinkOf<B>[]).map((link, j) => [[i, "links", j], link]) : [];
  });
export const linksOf = <B extends AnyBlock>(blocks: B[]): LinkOf<B>[] => linkEntries(blocks).map(([, link]) => link);

// The blocks with each link button changed, and each slide, which may be a link too.
export function mapLinks<B extends AnyBlock>(
  blocks: B[],
  { link, slide }: { link: (link: LinkOf<B>) => LinkOf<B>; slide?: (slide: SlideOf<B>) => SlideOf<B> },
): B[] {
  return blocks.map((block): B => {
    switch (block.kind) {
      case "link":
        return link(block as LinkOf<B>);
      case "group":
        return { ...block, links: (block.links as LinkOf<B>[]).map(link) };
      case "slides":
      case "gallery":
        return slide ? { ...block, slides: (block.slides as SlideOf<B>[]).map(slide) } : block;
      case "heading":
      case "text":
      case "embed":
      case "faq":
      case "map":
      case "feed":
        return block;
    }
  });
}

// The page's own content, in the order it is shown.
export const BlocksSection = z.object({
  type: z.literal("blocks"),
  blocks: z.array(Block).superRefine((blocks, ctx) => {
    // Every one over the limit is named, so that the editor marks its row.
    const pinned = linkEntries(blocks).filter(([, link]) => link.pinned);
    for (const [path] of pinned.slice(MAX_PINNED)) {
      ctx.addIssue({ code: "custom", path: [...path, "pinned"], message: `画面下に固定できるリンクは ${MAX_PINNED} つまでです` });
    }
  }),
});

export const SnsSection = z.object({
  type: z.literal("sns"),
  accounts: z.array(z.object({ platform: SnsPlatform, url: HttpUrl, openInBrowser: OpenInBrowser })),
});

export const Section = z.discriminatedUnion("type", [ProfileSection, BlocksSection, SnsSection]);
export type Section = z.infer<typeof Section>;

export const Sections = z.array(Section);

// Every image the blocks hold, by the id of what holds it: a link's image goes by the block's id,
// a slide's by the slide's.
function blockImages(blocks: Block[]): [id: string, image: StoredImage][] {
  return blocks.flatMap((block): [string, StoredImage][] => {
    switch (block.kind) {
      case "link":
        return block.image ? [[block.id, block.image]] : [];
      case "group":
        return blockImages(block.links);
      case "heading":
      case "text":
      case "embed":
      case "faq":
      case "map":
      case "feed":
        return [];
      case "slides":
      case "gallery":
        return block.slides.map((slide) => [slide.id, slide.image]);
    }
  });
}

// The id of the cover's image. Every other id is a UUID.
export const COVER_ID = "cover";

// Every image the editor uploads by id: the cover's and those of the blocks.
export function editorImages(sections: Section[]): [id: string, image: StoredImage][] {
  return sections.flatMap((section): [string, StoredImage][] => {
    switch (section.type) {
      case "profile":
        return section.cover ? [[COVER_ID, section.cover.image]] : [];
      case "blocks":
        return blockImages(section.blocks);
      case "sns":
        return [];
    }
  });
}

// Every uploaded image a page uses. A save deletes the ones it stops using.
export function pageImageKeys(sections: Section[]): string[] {
  const avatars = sections.flatMap((section) => (section.type === "profile" && section.avatarKey ? [section.avatarKey] : []));
  return [...avatars, ...editorImages(sections).map(([, image]) => image.key)];
}

// The URL of every feed block.
export const feedUrls = (sections: Section[]): string[] =>
  sections.flatMap((section) => (section.type === "blocks" ? section.blocks.flatMap((block) => (block.kind === "feed" ? [block.url] : [])) : []));

// One entry of a list on the page. An SNS account has no id, and is known by what it holds.
export const Entry = z.union([z.object({ block: z.string() }), z.object({ sns: z.object({ platform: SnsPlatform, url: z.string() }) })]);
export type Entry = z.infer<typeof Entry>;

type Period = { showFrom?: string; showUntil?: string };

// When both periods show. Two that never meet become one long over, as a period has to start before it ends.
function sharedPeriod(a: Period, b: Period): Period {
  const showFrom = [a.showFrom, b.showFrom].filter(Boolean).sort().at(-1);
  const showUntil = [a.showUntil, b.showUntil].filter(Boolean).sort()[0];
  return showFrom && showUntil && showFrom >= showUntil ? { showFrom: undefined, showUntil: "2000-01-01T00:00" } : { showFrom, showUntil };
}

// The blocks without one of them, which may be a link of a group. The links of a group that goes stay in its
// place, and show only when they did inside it.
export function withoutBlock<B extends AnyBlock>(blocks: B[], id: string): B[] {
  return blocks.flatMap((block): B[] => {
    if (block.kind !== "group") return block.id === id ? [] : [block];
    const links = block.links as LinkOf<B>[];
    if (block.id !== id) return [{ ...block, links: links.filter((link) => link.id !== id) }];
    return links.map((link) => ({ ...link, ...sharedPeriod(block, link) }));
  });
}

// The stored sections without one entry. Unchanged when it is already gone.
export function withoutEntry(sections: Section[], entry: Entry): Section[] {
  return sections.map((section) => {
    if ("sns" in entry) {
      if (section.type !== "sns") return section;
      const at = section.accounts.findIndex(({ platform, url }) => platform === entry.sns.platform && url === entry.sns.url);
      return { ...section, accounts: section.accounts.filter((_, i) => i !== at) };
    }
    if (section.type === "blocks") return { ...section, blocks: withoutBlock(section.blocks, entry.block).filter((block) => block.kind !== "group" || block.links.length > 0) };
    // A link that is gone is no longer the cover's button.
    if (section.type === "profile" && section.cover?.linkId === entry.block) return { ...section, cover: { ...section.cover, linkId: undefined } };
    return section;
  });
}

// The sections as one visitor's browser gets them: flagged links go through `open`, and the flag
// itself stays on the server. The URLs stored and edited stay as they are.
export function withExternalLinks(sections: Section[], open: ((url: string) => string) | null): Section[] {
  const resolve = <T extends { url?: string; openInBrowser?: boolean }>({ openInBrowser, ...link }: T) =>
    openInBrowser && open && link.url ? { ...link, url: open(link.url) } : link;
  return sections.map((section) => {
    switch (section.type) {
      case "profile":
        return section;
      case "blocks":
        return { ...section, blocks: mapLinks(section.blocks, { link: resolve, slide: resolve }) };
      case "sns":
        return { ...section, accounts: section.accounts.map(resolve) };
    }
  });
}
