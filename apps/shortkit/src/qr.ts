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
  const inside = size - 2 * EDGE;
  const middle = (width: number, height: number) => ({ x: (size - width) / 2, y: (size - height) / 2, width, height });
  // Under a third of the width.
  const logo = 2 * Math.floor(inside / 7) + 1;
  return { size, path: bars.join(""), logoArea: middle(logo, logo), textArea: middle(odd(inside * 0.45), odd(inside * 0.2)) };
}

/** The nearest odd number. The code's width is odd, so such an area sits in its middle on whole squares. */
const odd = (squares: number) => 2 * Math.round((squares - 1) / 2) + 1;
