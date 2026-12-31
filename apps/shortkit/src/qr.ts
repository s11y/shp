import { encode } from "uqr";

const EDGE = 4;

/** The QR code of `text` as an SVG path, one unit to a square, with the blank edge that scanners need. */
export function qrCode(text: string) {
  // H is the strongest error correction. It lets a scanner do without the squares under a logo.
  const { size, data } = encode(text, { ecc: "H", border: EDGE });
  // One bar per run of dark squares, so that no seams show inside a run.
  const bars = data.flatMap((row, y) =>
    [...row.map((dark) => (dark ? "1" : "0")).join("").matchAll(/1+/g)].map(({ index, 0: { length } }) => `M${index} ${y}h${length}v1h-${length}z`),
  );
  // About a quarter of the width. Odd, as the code is, so that it sits in the middle on whole squares.
  const logo = 2 * Math.floor((size - 2 * EDGE) / 8) + 1;
  return { size, path: bars.join(""), logoArea: { at: (size - logo) / 2, size: logo } };
}
