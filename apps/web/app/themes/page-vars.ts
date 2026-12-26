import type { CSSProperties } from "react";
import type { BlockOf } from "../../src/domain/section";
import type { ButtonFill, ThemeKey } from "../../src/domain/theme";
import { contrast, inkOn, readableOn } from "./color";

// The page color that each theme's CSS sets. Where it paints a gradient, the spot where its text is hardest to read.
export const PAGE_COLORS: Record<ThemeKey, string> = { soft: "#fbf6f0", editorial: "#f5f3ee", pop: "#ffe14d", mono: "#ffffff", night: "#222c4a", pastel: "#ebe5ff" };

// Attributes for a link's <a>. Only a chosen color sets variables, so each theme's CSS fallback is its default look.
export function linkColorProps({ color, textColor }: Pick<BlockOf<"link">, "color" | "textColor">, theme: ThemeKey) {
  if (!color && !textColor) return {};
  // The ink is an outline button's line, and its text while no text color is chosen.
  const button = color && { "--sk-link-ink": inkOn(color, PAGE_COLORS[theme]), "--sk-link-bg": color };
  const fg = textColor ?? (color && readableOn(color));
  const style = { ...button, "--sk-link-fg": fg, "--sk-link-text": textColor } as CSSProperties;
  return { "data-color": color, style };
}

export type LinkLook = { behind: string; text: string };

// What each theme's CSS draws for a link with no color of its own. `filled` is the solid and shadow fills.
const LINK_DEFAULTS: Record<ThemeKey, { ink: string; plain: LinkLook; filled: LinkLook }> = {
  soft: { ink: "#3b2f2a", plain: { behind: "#ffffff", text: "#3b2f2a" }, filled: { behind: "#f2ddd0", text: "#3b2f2a" } },
  editorial: { ink: "#1a1a1a", plain: { behind: PAGE_COLORS.editorial, text: "#1a1a1a" }, filled: { behind: "#1a1a1a", text: "#f5f3ee" } },
  pop: { ink: "#111111", plain: { behind: "#ffffff", text: "#111111" }, filled: { behind: "#ffffff", text: "#111111" } },
  mono: { ink: "#111111", plain: { behind: "#ffffff", text: "#111111" }, filled: { behind: "#111111", text: "#ffffff" } },
  night: { ink: "#c3d2ff", plain: { behind: "#1c2440", text: "#eef1fa" }, filled: { behind: "#a9c0ff", text: "#111627" } },
  pastel: { ink: "#5b4391", plain: { behind: "#f9f8ff", text: "#463754" }, filled: { behind: "#d9ccff", text: "#3a2a55" } },
};

// The text color a link gets while none is chosen, and the color its text sits on.
export function linkLook(color: string | undefined, theme: ThemeKey, fill: ButtonFill | undefined): LinkLook {
  const page = PAGE_COLORS[theme];
  const defaults = LINK_DEFAULTS[theme];
  if (fill === "outline") return { behind: page, text: color ? inkOn(color, page) : defaults.ink };
  if (color) return { behind: color, text: readableOn(color) };
  return fill ? defaults.filled : defaults.plain;
}

// Inline on each profile text element, so it wins over every theme rule, photo or not.
export function textColorStyle(color: string | undefined): CSSProperties | undefined {
  if (!color) return undefined;
  // The shadow over a photo is a dark halo. It helps light text and muddies dark text.
  const dark = contrast(color, "#ffffff") > contrast(color, "#000000");
  return dark ? { color, textShadow: "none" } : { color };
}
