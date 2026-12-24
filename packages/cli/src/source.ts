// An app package, wherever it comes from (release URL, .tar.gz, or a built app directory):
//   manifest.json | shp.app.ts   the manifest (a directory may use either; a tarball has manifest.json)
//   worker/                      prebuilt Worker bundle plus its wrangler.json(c)
//   migrations/                  D1 migrations (migrations/<BINDING>/ when the app has several D1s)
//   version.txt                  optional
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { packTarGz, safeRelPath, unpackTarGz } from "./tar.ts";

export type Source = { manifest: unknown; version?: string; files: Map<string, Buffer> };

export const PACKAGE_NAME = "shp-app.tar.gz";
const TOP_LEVEL = /^(manifest\.json|version\.txt|worker\/.+|migrations\/.+)$/;

export function fromTarGz(gz: Buffer): Source {
  const files = new Map<string, Buffer>();
  for (const f of unpackTarGz(gz)) {
    if (!TOP_LEVEL.test(f.path)) throw new Error(`Unexpected entry in ${PACKAGE_NAME}: ${f.path}`);
    files.set(f.path, f.data);
  }
  const manifest = files.get("manifest.json");
  if (!manifest) throw new Error(`${PACKAGE_NAME} has no manifest.json`);
  const version = files.get("version.txt")?.toString("utf8").trim() || undefined;
  files.delete("manifest.json");
  files.delete("version.txt");
  return { manifest: JSON.parse(manifest.toString("utf8")), version, files };
}

function walk(root: string, rel: string, out: Map<string, Buffer>): void {
  for (const entry of readdirSync(path.join(root, rel))) {
    const relPath = `${rel}/${entry}`;
    const abs = path.join(root, relPath);
    const stat = lstatSync(abs);
    if (stat.isSymbolicLink()) throw new Error(`Symlink not allowed in an app package: ${relPath}`);
    if (stat.isDirectory()) walk(root, relPath, out);
    else if (stat.isFile()) out.set(safeRelPath(relPath), readFileSync(abs));
  }
}

function exists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * An app built with React Router's Cloudflare plugin has no `worker/` directory: `build/server` holds the
 * Worker and its generated config, `build/client` the static assets. Map them to `worker/` and `worker/client/`.
 */
function addReactRouterBuild(root: string, files: Map<string, Buffer>): void {
  const built = new Map<string, Buffer>();
  const build = path.join(root, "build");
  for (const sub of ["server", "client"]) walk(build, sub, built);
  for (const [name, data] of built) {
    if (name.startsWith("server/.vite/")) continue;
    if (name === "server/wrangler.json") {
      // The plugin's output config carries absolute paths of the build machine; keep only what a deploy config needs.
      const { configPath: _a, userConfigPath: _b, topLevelName: _c, definedEnvironments: _d, ...config } = JSON.parse(data.toString("utf8"));
      files.set("worker/wrangler.json", Buffer.from(`${JSON.stringify({ ...config, assets: config.assets && { ...config.assets, directory: "./client" } }, null, 2)}\n`));
    } else {
      files.set(name.replace(/^server\//, "worker/").replace(/^client\//, "worker/client/"), data);
    }
  }
}

export async function fromDir(dir: string, opts: { version?: string } = {}): Promise<Source> {
  const root = path.resolve(dir);
  let manifest: unknown;
  if (exists(path.join(root, "shp.app.ts"))) {
    manifest = (await import(pathToFileURL(path.join(root, "shp.app.ts")).href)).default;
  } else if (exists(path.join(root, "manifest.json"))) {
    manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8"));
  } else {
    throw new Error(`${root} has neither shp.app.ts nor manifest.json`);
  }
  const files = new Map<string, Buffer>();
  if (!exists(path.join(root, "worker")) && exists(path.join(root, "build", "server", "wrangler.json"))) addReactRouterBuild(root, files);
  for (const sub of ["worker", "migrations"]) if (exists(path.join(root, sub))) walk(root, sub, files);
  for (const name of [...files.keys()]) if (name === "worker/wrangler.shp.json") files.delete(name);
  const version =
    opts.version ??
    (exists(path.join(root, "version.txt")) ? readFileSync(path.join(root, "version.txt"), "utf8").trim() : undefined) ??
    (exists(path.join(root, "package.json")) ? (JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version as string | undefined) : undefined);
  return { manifest, version, files };
}

export function toTarGz(source: Source): Buffer {
  return packTarGz([
    { path: "manifest.json", data: Buffer.from(`${JSON.stringify(source.manifest, null, 2)}\n`) },
    ...(source.version ? [{ path: "version.txt", data: Buffer.from(`${source.version}\n`) }] : []),
    ...[...source.files].map(([p, data]) => ({ path: p, data })),
  ]);
}

/** GitHub release page URLs become the download URL of the attached package. */
export function releaseDownloadUrl(url: string): { url: string; tag?: string } {
  const tag = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/tag\/([^/?#]+)/.exec(url);
  if (tag) return { url: `https://github.com/${tag[1]}/${tag[2]}/releases/download/${tag[3]}/${PACKAGE_NAME}`, tag: decodeURIComponent(tag[3]!) };
  const latest = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/latest\/?$/.exec(url);
  if (latest) return { url: `https://github.com/${latest[1]}/${latest[2]}/releases/latest/download/${PACKAGE_NAME}` };
  const dl = /\/releases\/download\/([^/]+)\//.exec(url);
  return { url, tag: dl ? decodeURIComponent(dl[1]!) : undefined };
}

export async function resolveSource(arg: string, fetchFn: typeof fetch, opts: { version?: string } = {}): Promise<Source> {
  if (/^https?:\/\//.test(arg)) {
    const { url, tag } = releaseDownloadUrl(arg);
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`Could not download ${url}: HTTP ${res.status}`);
    const source = fromTarGz(Buffer.from(await res.arrayBuffer()));
    source.version ??= tag;
    return source;
  }
  const stat = lstatSync(path.resolve(arg));
  if (stat.isDirectory()) return fromDir(arg, opts);
  return fromTarGz(readFileSync(path.resolve(arg)));
}
