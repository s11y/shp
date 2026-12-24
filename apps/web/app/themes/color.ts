// WCAG relative luminance of a #rrggbb color.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

// Text color that meets WCAG AA (4.5:1) on any #rrggbb background. The soft black is preferred over
// pure black; on a few mid tones only pure black is strong enough.
export function readableOn(hex: string): "#ffffff" | "#111111" | "#000000" {
  const best = contrast(hex, "#ffffff") > contrast(hex, "#111111") ? "#ffffff" : "#111111";
  return contrast(hex, best) >= 4.5 ? best : "#000000";
}
