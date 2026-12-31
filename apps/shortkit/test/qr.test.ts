import { expect, it } from "vitest";
import { qrCode } from "../src/qr";
import { scanCode } from "./scan";

// A steady "random" shade, so that a failure can be repeated.
let seed = 1;
const noise = () => ((seed = (seed * 48271) % 2147483647) % 2) * 255;

it.each([
  ["white", () => 255],
  ["black", () => 0],
  ["busy", noise],
])("can be read with a %s logo or text in the middle, however long the address", (_, shade) => {
  // From a short host and slug to a long host with the longest slug.
  for (let length = 20; length <= 100; length++) {
    const address = "https://s.example/".padEnd(length, "a1-b2c3x");
    const code = qrCode(address);
    for (const area of ["logoArea", "textArea"] as const) expect([length, area, scanCode(code, { ...code[area], shade })]).toEqual([length, area, address]);
  }
});
