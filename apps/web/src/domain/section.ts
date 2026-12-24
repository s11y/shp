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

export const LinksSection = z.object({
  type: z.literal("links"),
  items: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1, "ラベルを入力してください").max(100, "ラベルは 100 文字以内で入力してください"),
      url: HttpUrl,
      // Unset follows the page's link color.
      color: HexColor.optional(),
      openInBrowser: OpenInBrowser,
    }),
  ),
});

export const SnsSection = z.object({
  type: z.literal("sns"),
  accounts: z.array(z.object({ platform: SnsPlatform, url: HttpUrl, openInBrowser: OpenInBrowser })),
});

export const Section = z.discriminatedUnion("type", [ProfileSection, LinksSection, SnsSection]);
export type Section = z.infer<typeof Section>;

export const Sections = z.array(Section);

// The sections as one visitor's browser gets them: flagged links go through `open`, and the flag
// itself stays on the server. The URLs stored and edited stay as they are.
export function withExternalLinks(sections: Section[], open: ((url: string) => string) | null): Section[] {
  const resolve = <T extends { url: string; openInBrowser?: boolean }>({ openInBrowser, ...link }: T) =>
    openInBrowser && open ? { ...link, url: open(link.url) } : link;
  return sections.map((section) => {
    switch (section.type) {
      case "profile":
        return section;
      case "links":
        return { ...section, items: section.items.map(resolve) };
      case "sns":
        return { ...section, accounts: section.accounts.map(resolve) };
    }
  });
}
