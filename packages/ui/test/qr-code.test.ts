import { expect, it } from "vitest";
import { readable } from "../src/qr-code.tsx";

it.each([
  ["black on white", "#000000", "#ffffff", true],
  ["a mid blue on white", "#2563eb", "#ffffff", true],
  ["red on white", "#ff0000", "#ffffff", true],
  ["blue on grey", "#1d4ed8", "#c8c8c8", true],
  ["orange on white", "#ff8800", "#ffffff", false],
  ["yellow on white", "#ffff00", "#ffffff", false],
  ["white on black", "#ffffff", "#000000", false],
])("tells whether %s can be scanned", (_, dots, background, expected) => {
  expect(readable(dots, background)).toBe(expected);
});
