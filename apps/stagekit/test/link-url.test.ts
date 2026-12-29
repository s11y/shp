import { describe, expect, it } from "vitest";
import { LinkBlock } from "../src/domain/section";
import { toLinkUrl } from "../src/domain/link-url";

describe("リンク先の入力", () => {
  it.each([
    ["03-1234-5678", "tel:0312345678"],
    [" 090 1234 5678 ", "tel:09012345678"],
    ["０３−１２３４−５６７８", "tel:0312345678"],
    ["+81 (3) 1234-5678", "tel:+81312345678"],
    ["hana@example.com", "mailto:hana@example.com"],
    ["tel:0312345678", "tel:0312345678"],
    ["mailto:hana@example.com?subject=hi", "mailto:hana@example.com?subject=hi"],
    ["https://example.com/a@b.com", "https://example.com/a@b.com"],
  ])("%j は %s になり、保存できる", (typed, url) => {
    expect(toLinkUrl(typed)).toBe(url);
    expect(LinkBlock.safeParse({ kind: "link", id: "a", label: "a", url }).success).toBe(true);
  });

  it.each(["example.com/shop", "12345", "javascript:alert(1)", "javascript:alert(1)//https://a.jp", "data:text/html,a", "tel:javascript", "mailto:", "sms:0312345678"])(
    "%j は保存できない",
    (typed) => {
      expect(LinkBlock.safeParse({ kind: "link", id: "a", label: "a", url: toLinkUrl(typed) }).success).toBe(false);
    },
  );
});
