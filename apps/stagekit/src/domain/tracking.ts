import { z } from "zod";
import { appendQuery, isWebUrl } from "./link-url";
import type { Block, Section } from "./section";

const utmValue = (name: string) => z.string().trim().max(100, `${name}は 100 文字以内で入力してください`);

export const Utm = z.object({
  source: utmValue("参照元").min(1, "参照元を入力してください"),
  medium: utmValue("メディア").min(1, "メディアを入力してください"),
  campaign: utmValue("キャンペーン").optional(),
});
export type Utm = z.infer<typeof Utm>;

export const DEFAULT_UTM: Utm = { source: "stagekit", medium: "social" };

// What the owner measures the public page with, besides stagekit's own counts. Absent is off.
export const Tracking = z.object({
  // Both ids are written into a script on the public page, so nothing but these characters may pass.
  googleAnalyticsId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^G-[A-Z0-9]{4,20}$/, "G- で始まる測定 ID を入力してください")
    .optional(),
  metaPixelId: z
    .string()
    .trim()
    .regex(/^\d{10,20}$/, "ピクセル ID を数字だけで入力してください")
    .optional(),
  utm: Utm.optional(),
});
export type Tracking = z.infer<typeof Tracking>;

// A link the owner already tagged keeps its own tags, all of them: mixing two campaigns would describe neither.
export function tagUrl(url: string, { source, medium, campaign }: Utm): string {
  if (!isWebUrl(url) || [...new URL(url).searchParams.keys()].some((key) => key.toLowerCase().startsWith("utm_"))) return url;
  const tags = { utm_source: source, utm_medium: medium, ...(campaign ? { utm_campaign: campaign } : {}) };
  return appendQuery(url, Object.entries(tags).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&"));
}

// The sections with UTM parameters on the links of the blocks. SNS accounts stay as they are: the owner cannot
// see the analytics of those sites.
export function withUtm(sections: Section[], utm: Utm | undefined): Section[] {
  if (!utm) return sections;
  const tag = <T extends { url?: string }>(link: T): T => (link.url ? { ...link, url: tagUrl(link.url, utm) } : link);
  const tagBlock = (block: Block): Block => {
    switch (block.kind) {
      case "link":
        return tag(block);
      case "slides":
      case "gallery":
        return { ...block, slides: block.slides.map(tag) };
      case "heading":
      case "text":
      case "embed":
      case "faq":
      // Google's analytics are not the owner's to see.
      case "map":
      // The articles are not in the sections. The page tags them with tagUrl.
      case "feed":
        return block;
    }
  };
  return sections.map((section) => (section.type === "blocks" ? { ...section, blocks: section.blocks.map(tagBlock) } : section));
}
