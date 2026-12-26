import { z } from "zod";

export const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "#rrggbb 形式で指定してください");

export const THEME_KEYS = ["soft", "editorial", "pop", "mono", "night", "pastel"] as const;
export const ThemeKey = z.enum(THEME_KEYS, { error: "テーマを選んでください" });
export type ThemeKey = z.infer<typeof ThemeKey>;

// Stored settings are validated on read, so a key is never removed from this list.
export const FONT_KEYS = [
  "noto-sans-jp",
  "zen-maru-gothic",
  "shippori-mincho",
  "klee-one",
  "kaisei-decol",
  "yusei-magic",
  "hachi-maru-pop",
  "mochiy-pop-one",
] as const;
export const FontKey = z.enum(FONT_KEYS, { error: "フォントを選んでください" });
export type FontKey = z.infer<typeof FontKey>;

// Stored settings are validated on read, so a value is never removed from these lists.
export const BUTTON_SHAPES = ["pill", "rounded", "square"] as const;
export const ButtonShape = z.enum(BUTTON_SHAPES, { error: "ボタンの形を選んでください" });
export type ButtonShape = z.infer<typeof ButtonShape>;

export const BUTTON_FILLS = ["solid", "outline", "shadow"] as const;
export const ButtonFill = z.enum(BUTTON_FILLS, { error: "ボタンの塗りを選んでください" });
export type ButtonFill = z.infer<typeof ButtonFill>;

export const BACKGROUND_KEY_PATTERN = /^backgrounds\/[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;
export const MAX_BACKGROUND_DIM = 80;
export const DEFAULT_BACKGROUND_DIM = 30;

export const Background = z.object({
  key: z.string().regex(BACKGROUND_KEY_PATTERN, "背景画像の指定が不正です"),
  // Percent of the dark overlay between the image and the page, so that text stays readable.
  dim: z
    .int("暗さは整数で指定してください")
    .min(0, "暗さは 0〜80% にしてください")
    .max(MAX_BACKGROUND_DIM, "暗さは 0〜80% にしてください"),
});
export type Background = z.infer<typeof Background>;

export const ThemeSettings = z.object({
  background: Background.optional(),
  // Unset keeps the theme's own fonts.
  font: FontKey.optional(),
  // The link buttons. Unset keeps the theme's own shape or fill.
  buttonShape: ButtonShape.optional(),
  buttonFill: ButtonFill.optional(),
});
export type ThemeSettings = z.infer<typeof ThemeSettings>;

export const ThemeChoice = z.object({ themeKey: ThemeKey, settings: ThemeSettings });
export type ThemeChoice = z.infer<typeof ThemeChoice>;

export const DEFAULT_THEME: ThemeChoice = { themeKey: "soft", settings: {} };
