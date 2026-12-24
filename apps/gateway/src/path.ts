import { matchesAny, type PathGlob } from "@shp/app-sdk";

export class MalformedPathError extends Error {}

function decodeOnce(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new MalformedPathError(s);
  }
}

// An app's router may treat these differently from us, so we cannot pick one reading.
const AMBIGUOUS = /[\\]|%2f|%5c/i;

function canonical(path: string): string {
  const out: string[] = [];
  for (const raw of path.split("/")) {
    const seg = (raw.split(";")[0] ?? "").toLowerCase();
    if (seg === "" || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return `/${out.join("/")}`;
}

/**
 * True when `pathname` (the raw, still percent-encoded URL path) may reach a
 * protected route under any reading an app's router might apply: one or two
 * rounds of percent-decoding, duplicate slashes, dot segments, `;params`, case.
 * Throws MalformedPathError on invalid percent-encoding.
 */
export function isProtectedPath(pathname: string, globs: readonly PathGlob[]): boolean {
  const once = decodeOnce(pathname);
  if (AMBIGUOUS.test(once)) return true;
  const lowered = globs.map((g) => g.toLowerCase());
  const readings = [once];
  try {
    readings.push(decodeURIComponent(once));
  } catch {
    // a literal "%" in the path after one decode is legitimate; only the first reading applies
  }
  return readings.some((r) => AMBIGUOUS.test(r) || matchesAny(canonical(r), lowered));
}
