import type { CSSProperties } from "react";
import { contrast, readableOn } from "./color";

// Attributes for a link's <a>. Only a chosen color sets the variables, so each theme's CSS fallback is its default look.
export function linkColorProps(color: string | undefined) {
  if (!color) return {};
  const style = { "--sk-link-bg": color, "--sk-link-fg": readableOn(color) } as CSSProperties;
  return { "data-color": color, style };
}

// Inline on each profile text element, so it wins over every theme rule, photo or not.
export function textColorStyle(color: string | undefined): CSSProperties | undefined {
  if (!color) return undefined;
  // The shadow over a photo is a dark halo. It helps light text and muddies dark text.
  const dark = contrast(color, "#ffffff") > contrast(color, "#000000");
  return dark ? { color, textShadow: "none" } : { color };
}
