export type PathGlob = string;

function segments(path: string): string[] {
  return path.split("/").filter((s) => s !== "");
}

function matchSegments(glob: string[], path: string[]): boolean {
  const [g, ...gRest] = glob;
  if (g === undefined) return path.length === 0;
  if (g === "**") {
    for (let i = 0; i <= path.length; i++) {
      if (matchSegments(gRest, path.slice(i))) return true;
    }
    return false;
  }
  const [p, ...pRest] = path;
  if (p === undefined) return false;
  return (g === "*" || g === p) && matchSegments(gRest, pRest);
}

export function matchesGlob(path: string, glob: PathGlob): boolean {
  return matchSegments(segments(glob), segments(path));
}

export function matchesAny(path: string, globs: readonly PathGlob[]): boolean {
  return globs.some((g) => matchesGlob(path, g));
}
