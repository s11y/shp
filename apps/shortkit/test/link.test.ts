import { expect, it } from "vitest";
import { destination, randomSlug, Slug } from "../src/link";

const parse = (typed: string) => destination(["admin.example", "s.example"]).safeParse(typed);

it.each([
  ["example.com/a?b=1#c", "https://example.com/a?b=1#c"],
  ["  HTTP://Example.com  ", "http://example.com/"],
  ["example.com:8080/x", "https://example.com:8080/x"],
  ["https://日本.jp/道", "https://xn--wgv71a.jp/%E9%81%93"],
  ["https://other.s.example/", "https://other.s.example/"],
])("reads %s as %s", (typed, href) => {
  expect(parse(typed).data).toBe(href);
});

it.each([
  "",
  "javascript:alert(1)",
  "JavaScript:alert(1)",
  "data:text/html,x",
  "mailto:a@example.com",
  "ftp://example.com",
  "https://user@example.com",
  "https://user:pass@example.com",
  "user:pass@example.com",
  "not a url",
  "https://s.example/abc",
  "https://admin.example/abc",
  "S.EXAMPLE./abc",
  "s.example:8787/abc",
  `https://example.com/${"a".repeat(2048)}`,
])("refuses %j", (typed) => {
  expect(parse(typed).success).toBe(false);
});

it("takes a URL of exactly 2048 characters", () => {
  expect(parse(`https://example.com/${"a".repeat(2028)}`).data).toHaveLength(2048);
});

it("reads a slug without its spaces and capitals", () => {
  expect(Slug.parse(" Spring-Sale ")).toBe("spring-sale");
  for (const text of ["a", "a1", "x".repeat(40)]) expect(Slug.parse(text)).toBe(text);
});

it.each(["", "-a", "a-", "a_b", "a.b", "a/b", "a b", "日本", "x".repeat(41), "admin", "Assets"])("refuses the slug %j", (text) => {
  expect(Slug.safeParse(text).success).toBe(false);
});

it("makes up slugs of 6 characters that are not mistaken for one another", () => {
  const slugs = Array.from({ length: 2000 }, randomSlug);
  for (const slug of slugs) expect(slug).toMatch(/^[2-9a-hjkmnp-z]{6}$/);
  expect(new Set(slugs).size).toBe(slugs.length);
  expect(new Set(slugs.join(""))).toHaveLength(31);
});
