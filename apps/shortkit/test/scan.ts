import jsQR from "jsqr";

const SCALE = 4;

/** What a scanner reads from the code. `cover` is painted over it, each pixel in the shade it gives, from 0 to 255. */
export function scanCode(code: { size: number; path: string }, cover?: { x: number; y: number; width: number; height: number; shade: () => number }) {
  const width = code.size * SCALE;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  const paint = (x: number, y: number, w: number, h: number, shade: () => number) => {
    for (let row = y * SCALE; row < (y + h) * SCALE; row++) {
      for (let column = x * SCALE; column < (x + w) * SCALE; column++) pixels.fill(shade(), (row * width + column) * 4, (row * width + column) * 4 + 3);
    }
  };
  for (const [, x, y, length] of code.path.matchAll(/M(\d+) (\d+)h(\d+)/g)) paint(Number(x), Number(y), Number(length), 1, () => 0);
  if (cover) paint(cover.x, cover.y, cover.width, cover.height, cover.shade);
  return jsQR(pixels, width, width)?.data;
}
