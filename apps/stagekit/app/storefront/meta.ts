import type { Section } from "../../src/domain/section";
import { mediaPath } from "./media";

export type PublicMeta = {
  title: string;
  description: string;
  image: string | null;
  url: string;
};

export function buildMeta(input: {
  studioName: string;
  pageTitle: string;
  sections: Section[];
  origin: string;
}): PublicMeta {
  const profile = input.sections.find((s) => s.type === "profile");
  const imageKey = profile?.avatarKey ?? profile?.cover?.image.key;
  return {
    // The page row's title and the studio name start as the first operator's account name, so a profile saved
    // without a name must not fall back to them.
    title: profile ? profile.pageTitle || profile.displayName || new URL(input.origin).host : input.pageTitle || input.studioName,
    description: profile?.bio ?? "",
    image: imageKey ? `${input.origin}${mediaPath(imageKey)}` : null,
    url: `${input.origin}/`,
  };
}

export function metaTags(m: PublicMeta) {
  return [
    { title: m.title },
    ...(m.description ? [{ name: "description", content: m.description }] : []),
    { property: "og:type", content: "website" },
    { property: "og:title", content: m.title },
    ...(m.description ? [{ property: "og:description", content: m.description }] : []),
    ...(m.image ? [{ property: "og:image", content: m.image }] : []),
    { property: "og:url", content: m.url },
    { name: "twitter:card", content: m.image ? "summary_large_image" : "summary" },
  ];
}
