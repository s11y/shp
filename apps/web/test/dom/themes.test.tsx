import { describe, expect, it } from "vitest";
import { contrast } from "../../app/themes/color";
import { THEMES } from "../../app/themes";
import { linkLook } from "../../app/themes/page-vars";
import { BUTTON_FILLS, THEME_KEYS } from "../../src/domain/theme";

describe("テーマの色", () => {
  it.each(THEME_KEYS)("%s は色を選んでいないボタンと表示名が 4.5:1 以上で読める", (key) => {
    const theme = THEMES[key];
    expect(contrast(theme.textDefault, theme.background)).toBeGreaterThanOrEqual(4.5);
    for (const fill of [undefined, ...BUTTON_FILLS]) {
      const { behind, text } = linkLook(undefined, key, fill);
      expect(contrast(text, behind), `${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(THEME_KEYS)("%s の用意した文字の色は、読みにくいと知らせる濃さにならない", (key) => {
    const { textPresets, background } = THEMES[key];
    for (const preset of textPresets) expect(contrast(preset, background), preset).toBeGreaterThanOrEqual(3);
  });

  // The link's text color choice puts white and black before the first two presets.
  it.each(THEME_KEYS)("%s の用意した色に重なりがない", (key) => {
    const { colorPresets, textPresets } = THEMES[key];
    const choices = ["#ffffff", "#111111", textPresets[0], textPresets[1]].map((color) => color.toLowerCase());
    expect(new Set(choices).size).toBe(choices.length);
    expect(new Set([...colorPresets]).size).toBe(colorPresets.length);
  });
});
