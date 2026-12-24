// Minimal ustar reader and writer for `shp-app.tar.gz`. The reader refuses anything that could
// write outside the target directory: absolute paths, `..`, backslashes, links and devices.
import { gunzipSync, gzipSync } from "node:zlib";

export type TarFile = { path: string; data: Buffer };

const BLOCK = 512;
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;

/** Returns the normalized relative path, or throws. Used for tar entries and for paths we write to disk. */
export function safeRelPath(raw: string): string {
  if (raw.includes("\0") || raw.includes("\\")) throw new Error(`Unsafe path in archive: ${JSON.stringify(raw)}`);
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) throw new Error(`Absolute path in archive: ${raw}`);
  const parts = raw.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.length === 0 || parts.includes("..")) throw new Error(`Unsafe path in archive: ${raw}`);
  return parts.join("/");
}

function octal(field: Buffer): number {
  if (field[0]! & 0x80) throw new Error("Unsupported tar size encoding");
  const s = field.toString("latin1").replace(/\0.*$/s, "").trim();
  return s === "" ? 0 : Number.parseInt(s, 8);
}

const cstr = (b: Buffer) => b.toString("utf8").replace(/\0.*$/s, "");

function paxPath(data: Buffer): string | undefined {
  let off = 0;
  let path: string | undefined;
  while (off < data.length) {
    const space = data.indexOf(0x20, off);
    if (space === -1) break;
    const len = Number.parseInt(data.toString("latin1", off, space), 10);
    if (!(len > 0)) break;
    const record = data.toString("utf8", space + 1, off + len - 1);
    const eq = record.indexOf("=");
    if (record.slice(0, eq) === "path") path = record.slice(eq + 1);
    off += len;
  }
  return path;
}

export function readTar(tar: Buffer): TarFile[] {
  const files = new Map<string, Buffer>();
  let off = 0;
  let nextName: string | undefined;
  while (off + BLOCK <= tar.length) {
    const h = tar.subarray(off, off + BLOCK);
    if (h.every((b) => b === 0)) break;
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i]!;
    if (sum !== octal(h.subarray(148, 156))) throw new Error("Corrupt tar header");
    const size = octal(h.subarray(124, 136));
    const type = String.fromCharCode(h[156] || 0x30);
    const body = tar.subarray(off + BLOCK, off + BLOCK + size);
    if (body.length !== size) throw new Error("Truncated tar");
    off += BLOCK + Math.ceil(size / BLOCK) * BLOCK;

    if (type === "x") {
      nextName = paxPath(body) ?? nextName;
      continue;
    }
    if (type === "g") continue;
    if (type === "L") {
      nextName = cstr(body);
      continue;
    }
    let name = nextName;
    nextName = undefined;
    if (name === undefined) {
      name = cstr(h.subarray(0, 100));
      const prefix = h.toString("latin1", 257, 262) === "ustar" ? cstr(h.subarray(345, 500)) : "";
      if (prefix) name = `${prefix}/${name}`;
    }
    const path = safeRelPath(name);
    if (type === "5") continue;
    if (type !== "0") throw new Error(`Archive entry ${path} is not a regular file (type ${JSON.stringify(type)}); links and devices are refused`);
    if (files.has(path)) throw new Error(`Duplicate entry in archive: ${path}`);
    files.set(path, Buffer.from(body));
  }
  return [...files].map(([path, data]) => ({ path, data }));
}

function header(path: string, size: number): Buffer {
  let name = path;
  let prefix = "";
  if (Buffer.byteLength(name) > 100) {
    const cut = [...path.matchAll(/\//g)].map((m) => m.index!).find((i) => i <= 155 && Buffer.byteLength(path) - i - 1 <= 100);
    if (cut === undefined) throw new Error(`Path too long for tar: ${path}`);
    prefix = path.slice(0, cut);
    name = path.slice(cut + 1);
  }
  const h = Buffer.alloc(BLOCK);
  h.write(name, 0, 100, "utf8");
  h.write("0000644\0", 100, "latin1");
  h.write("0000000\0", 108, "latin1");
  h.write("0000000\0", 116, "latin1");
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1");
  h.write("00000000000\0", 136, "latin1");
  h.fill(0x20, 148, 156);
  h.write("0", 156, "latin1");
  h.write("ustar\0", 257, "latin1");
  h.write("00", 263, "latin1");
  h.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1");
  return h;
}

/** Deterministic: sorted entries, zero mtime. */
export function createTar(files: TarFile[]): Buffer {
  const parts: Buffer[] = [];
  for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    parts.push(header(safeRelPath(f.path), f.data.length), f.data, Buffer.alloc((BLOCK - (f.data.length % BLOCK)) % BLOCK));
  }
  parts.push(Buffer.alloc(BLOCK * 2));
  return Buffer.concat(parts);
}

export const packTarGz = (files: TarFile[]): Buffer => gzipSync(createTar(files));

export function unpackTarGz(gz: Buffer): TarFile[] {
  return readTar(gunzipSync(gz, { maxOutputLength: MAX_UNPACKED_BYTES }));
}
