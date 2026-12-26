import { z } from "zod";
import { HexColor } from "./theme";

export const SNS_PLATFORMS = ["x", "instagram", "youtube", "tiktok", "threads", "line"] as const;
export const SnsPlatform = z.enum(SNS_PLATFORMS);
export type SnsPlatform = z.infer<typeof SnsPlatform>;

// z.url() accepts any scheme, including javascript:. These URLs become hrefs.
const HttpUrl = z
  .url({ error: "URL の形式で入力してください", abort: true })
  .refine((value) => /^https?:\/\//i.test(value), { message: "http(s) の URL のみ指定できます" });

// Inside an SNS app's in-app browser, a tap asks for Safari or Chrome (see in-app.ts). Absent is off.
const OpenInBrowser = z.boolean().optional();

export const ProfileSection = z.object({
  type: z.literal("profile"),
  avatarKey: z.string().min(1).nullable(),
  displayName: z.string().min(1, "表示名を入力してください").max(100, "表示名は 100 文字以内で入力してください"),
  bio: z.string().max(1000, "紹介文は 1000 文字以内で入力してください"),
  // Name, bio and the theme's profile labels. Unset is the theme's own colors.
  textColor: HexColor.optional(),
});

const BlockId = z.string().min(1);

export const LinkBlock = z.object({
  kind: z.literal("link"),
  id: BlockId,
  label: z.string().min(1, "ラベルを入力してください").max(100, "ラベルは 100 文字以内で入力してください"),
  url: HttpUrl,
  // Unset follows the page's link color.
  color: HexColor.optional(),
  openInBrowser: OpenInBrowser,
});

export const HeadingBlock = z.object({
  kind: z.literal("heading"),
  id: BlockId,
  text: z.string().min(1, "見出しを入力してください").max(100, "見出しは 100 文字以内で入力してください"),
});

export const TextBlock = z.object({
  kind: z.literal("text"),
  id: BlockId,
  // Line breaks are part of the text, and the themes keep them.
  text: z.string().min(1, "テキストを入力してください").max(1000, "テキストは 1000 文字以内で入力してください"),
});

export const Block = z.discriminatedUnion("kind", [LinkBlock, HeadingBlock, TextBlock]);
export type Block = z.infer<typeof Block>;
export type BlockKind = Block["kind"];
export type BlockOf<K extends BlockKind> = Extract<Block, { kind: K }>;

// The page's own content, in the order it is shown.
export const BlocksSection = z.object({
  type: z.literal("blocks"),
  blocks: z.array(Block),
});

export const SnsSection = z.object({
  type: z.literal("sns"),
  accounts: z.array(z.object({ platform: SnsPlatform, url: HttpUrl, openInBrowser: OpenInBrowser })),
});

export const Section = z.discriminatedUnion("type", [ProfileSection, BlocksSection, SnsSection]);
export type Section = z.infer<typeof Section>;

export const Sections = z.array(Section);

// The sections as one visitor's browser gets them: flagged links go through `open`, and the flag
// itself stays on the server. The URLs stored and edited stay as they are.
export function withExternalLinks(sections: Section[], open: ((url: string) => string) | null): Section[] {
  const resolve = <T extends { url: string; openInBrowser?: boolean }>({ openInBrowser, ...link }: T) =>
    openInBrowser && open ? { ...link, url: open(link.url) } : link;
  const resolveBlock = (block: Block): Block => {
    switch (block.kind) {
      case "link":
        return resolve(block);
      case "heading":
      case "text":
        return block;
    }
  };
  return sections.map((section) => {
    switch (section.type) {
      case "profile":
        return section;
      case "blocks":
        return { ...section, blocks: section.blocks.map(resolveBlock) };
      case "sns":
        return { ...section, accounts: section.accounts.map(resolve) };
    }
  });
}
