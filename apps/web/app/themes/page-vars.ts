import type { CSSProperties } from "react";
import type { ThemeKey } from "../../src/domain/theme";
import { contrast, inkOn, readableOn } from "./color";

// The page color that each theme's CSS sets. All are light.
export const PAGE_COLORS: Record<ThemeKey, string> = { soft: "#fbf6f0", editorial: "#f5f3ee", pop: "#ffe14d" };

// Attributes for a link's <a>. Only a chosen color sets the variables, so each theme's CSS fallback is its default look.
export function linkColorProps(color: string | undefined, theme: ThemeKey) {
  if (!color) return {};
  // The ink is the color of an outline button, which has the page behind its text.
  const style = { "--sk-link-ink": inkOn(color, PAGE_COLORS[theme]), "--sk-link-bg": color, "--sk-link-fg": readableOn(color) } as CSSProperties;
  return { "data-color": color, style };
}

// Inline on each profile text element, so it wins over every theme rule, photo or not.
export function textColorStyle(color: string | undefined): CSSProperties | undefined {
  if (!color) return undefined;
  // The shadow over a photo is a dark halo. It helps light text and muddies dark text.
  const dark = contrast(color, "#ffffff") > contrast(color, "#000000");
  return dark ? { color, textShadow: "none" } : { color };
}
