import { encode } from "uqr";

/** The QR code of `text` as an SVG path, one unit to a square, with the blank edge that scanners need. */
export function qrCode(text: string): { size: number; path: string } {
  const { size, data } = encode(text, { ecc: "M", border: 4 });
  // One bar per run of dark squares, so that no seams show inside a run.
  const bars = data.flatMap((row, y) =>
    [...row.map((dark) => (dark ? "1" : "0")).join("").matchAll(/1+/g)].map(({ index, 0: { length } }) => `M${index} ${y}h${length}v1h-${length}z`),
  );
  return { size, path: bars.join("") };
}
