import { describe, expect, it } from "vitest";
import { defineApp, matchesAny, parseManifest, resourceName, workerName } from "../src/index.ts";

const valid = { id: "stagekit", name: "stagekit", resources: { d1: ["DB"], r2: ["MEDIA"] }, protected: ["/admin/**"] };

describe("manifest", () => {
  it("accepts a valid manifest and defaults access to admins", () => {
    const m = defineApp(valid);
    expect(m.access).toBe("admins");
    expect(workerName(m.id)).toBe("shp-stagekit");
    expect(resourceName(m.id, "MEDIA")).toBe("shp-stagekit--media");
  });

  it("leaves spaces out unless the app sets it, so that gateways that do not know it accept the manifest", () => {
    expect(defineApp(valid)).not.toHaveProperty("spaces");
    expect(defineApp({ ...valid, spaces: true }).spaces).toBe(true);
  });

  it.each(["A", "a", "ab", "ab-", "-ab", "1abc", "Abc", "a_b", "a".repeat(33)])("rejects id %s", (id) => {
    expect(() => parseManifest({ ...valid, id })).toThrow();
  });

  it("accepts the shortest and longest ids", () => {
    expect(() => parseManifest({ ...valid, id: "abc" })).not.toThrow();
    expect(() => parseManifest({ ...valid, id: "a".repeat(32) })).not.toThrow();
  });

  it("rejects unknown resource kinds, unknown keys, and lowercase bindings", () => {
    expect(() => parseManifest({ ...valid, resources: { queues: ["Q"] } })).toThrow();
    expect(() => parseManifest({ ...valid, extra: 1 })).toThrow();
    expect(() => parseManifest({ ...valid, resources: { d1: ["db"] } })).toThrow();
    expect(() => parseManifest({ ...valid, access: "everyone" })).toThrow();
  });
});

describe("path globs", () => {
  const admin = ["/admin/**"];
  it.each([
    ["/admin", true],
    ["/admin/", true],
    ["/admin/a/b", true],
    ["/administrator", false],
    ["/", false],
    ["/x/admin", false],
  ])("/admin/** vs %s", (path, expected) => {
    expect(matchesAny(path, admin)).toBe(expected);
  });

  it("* matches exactly one segment", () => {
    expect(matchesAny("/a/b", ["/a/*"])).toBe(true);
    expect(matchesAny("/a", ["/a/*"])).toBe(false);
    expect(matchesAny("/a/b/c", ["/a/*"])).toBe(false);
    expect(matchesAny("/a/b/c", ["/a/*/c"])).toBe(true);
  });

  it("** in the middle matches zero or more segments", () => {
    expect(matchesAny("/a/c", ["/a/**/c"])).toBe(true);
    expect(matchesAny("/a/x/y/c", ["/a/**/c"])).toBe(true);
    expect(matchesAny("/a/x/y/d", ["/a/**/c"])).toBe(false);
  });

  it("matches if any glob matches", () => {
    expect(matchesAny("/me", ["/admin/**", "/me"])).toBe(true);
    expect(matchesAny("/me", [])).toBe(false);
  });
});

describe("予約された ID", () => {
  it("gateway はゲートウェイ自身のホスト名なのでアプリ ID に使えない", () => {
    expect(() => defineApp({ id: "gateway", name: "x", resources: {}, protected: [] })).toThrow();
  });
});

describe("manifest admin", () => {
  it("accepts an admin path covered by protected", () => {
    expect(parseManifest({ ...valid, admin: "/admin" }).admin).toBe("/admin");
  });

  it("is optional", () => {
    expect(parseManifest(valid).admin).toBeUndefined();
  });

  it.each(["/other", "/administrator", "admin"])("rejects admin %s that protected does not cover", (admin) => {
    expect(() => parseManifest({ ...valid, admin })).toThrow();
  });
});
