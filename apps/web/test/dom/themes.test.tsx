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
});
