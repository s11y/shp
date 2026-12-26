import type { CSSProperties } from "react";
import { FONT_KEYS, type FontKey } from "../../src/domain/theme";

export type FontDefinition = {
  label: string;
  // The family's name on Google Fonts.
  family: string;
  // What draws the text until the web font arrives.
  fallback: string;
  // The regular weight, then the bold one. A family without a bold has only the first.
  weights: readonly [number] | readonly [number, number];
};

const SANS = '"Hiragino Sans", "Noto Sans JP", sans-serif';
const ROUNDED = `"Hiragino Maru Gothic ProN", ${SANS}`;
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", serif';

export const FONTS: Record<FontKey, FontDefinition> = {
  "noto-sans-jp": { label: "ゴシック", family: "Noto Sans JP", fallback: SANS, weights: [400, 700] },
  "zen-maru-gothic": { label: "丸ゴシック", family: "Zen Maru Gothic", fallback: ROUNDED, weights: [500, 700] },
  "shippori-mincho": { label: "明朝", family: "Shippori Mincho", fallback: SERIF, weights: [500, 700] },
  "klee-one": { label: "手書き", family: "Klee One", fallback: SERIF, weights: [400, 600] },
  "kaisei-decol": { label: "レトロ", family: "Kaisei Decol", fallback: SERIF, weights: [400, 700] },
  "yusei-magic": { label: "マーカー", family: "Yusei Magic", fallback: SANS, weights: [400] },
  "hachi-maru-pop": { label: "まる文字", family: "Hachi Maru Pop", fallback: ROUNDED, weights: [400] },
  "mochiy-pop-one": { label: "ぽってり", family: "Mochiy Pop One", fallback: SANS, weights: [400] },
};

const stack = ({ family, fallback }: FontDefinition) => `"${family}", ${fallback}`;

const familyParam = (family: string, weights: readonly number[]) =>
  `family=${family.replaceAll(" ", "+")}:wght@${weights.join(";")}`;

const stylesheet = (query: string) => `https://fonts.googleapis.com/css2?${query}&display=swap`;

export const fontHref = ({ family, weights }: FontDefinition) => stylesheet(familyParam(family, weights));

// Replaces the variables that each theme's CSS sets for its own fonts.
export function fontStyle(font: FontDefinition): CSSProperties {
  const [regular, bold = regular] = font.weights;
  return {
    "--sk-font-body": stack(font),
    "--sk-font-display": stack(font),
    "--sk-font-display-weight": bold,
    // A browser-made bold smears Japanese text, so a family without one stays regular.
    fontSynthesis: font.weights.length === 1 ? "none" : undefined,
  } as CSSProperties;
}

// One stylesheet with only the sample's characters, so that no whole font is downloaded for the font choice.
export function sampleFontsHref(sample: string): string {
  const families = FONT_KEYS.map((key) => familyParam(FONTS[key].family, [FONTS[key].weights[0]])).join("&");
  return stylesheet(`${families}&text=${encodeURIComponent([...new Set(sample)].join(""))}`);
}

export const sampleFontStyle = (font: FontDefinition): CSSProperties => ({
  fontFamily: stack(font),
  fontWeight: font.weights[0],
});
