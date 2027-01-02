import { BLOCK_IMAGE_KEY_PATTERN } from "../domain/section";
import { BACKGROUND_KEY_PATTERN } from "../domain/theme";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;
export type ImageType = keyof typeof IMAGE_TYPES;

// Every uploaded image is stored as <kind>/<uuid>.<ext>. Only keys of these shapes are served or deleted.
const KEY_PATTERNS = {
  avatars: /^avatars\/[0-9a-f-]{36}\.(png|jpg|webp|gif)$/,
  backgrounds: BACKGROUND_KEY_PATTERN,
  blocks: BLOCK_IMAGE_KEY_PATTERN,
};
export type ImageKind = keyof typeof KEY_PATTERNS;

export function isMediaKey(key: string): boolean {
  return Object.values(KEY_PATTERNS).some((pattern) => pattern.test(key));
}

const startsWith = (bytes: Uint8Array, signature: (number | null)[], offset = 0) =>
  signature.every((b, i) => b === null || bytes[offset + i] === b);

// The type comes from the file's own bytes. The type the client sent is never used.
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38, null, 0x61]) && (bytes[4] === 0x37 || bytes[4] === 0x39)) {
    return "image/gif";
  }
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  return null;
}

export type ImageCheck =
  | { ok: true; bytes: ArrayBuffer; contentType: ImageType }
  | { ok: false; error: string };

export type CheckedImage = Extract<ImageCheck, { ok: true }>;

export async function checkImage(file: File): Promise<ImageCheck> {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "画像は 5MB 以下にしてください" };
  const bytes = await file.arrayBuffer();
  const contentType = sniffImageType(new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
  if (!contentType) return { ok: false, error: "PNG・JPEG・WebP・GIF の画像を選んでください" };
  return { ok: true, bytes, contentType };
}

export async function putImage(
  bucket: R2Bucket,
  kind: ImageKind,
  check: CheckedImage,
): Promise<string> {
  const key = `${kind}/${crypto.randomUUID()}.${IMAGE_TYPES[check.contentType]}`;
  await bucket.put(key, check.bytes, { httpMetadata: { contentType: check.contentType } });
  return key;
}

// What R2 takes in one call.
const DELETE_LIMIT = 1000;

export async function deleteImages(bucket: R2Bucket, keys: string[]): Promise<void> {
  const images = keys.filter(isMediaKey);
  for (let i = 0; i < images.length; i += DELETE_LIMIT) await bucket.delete(images.slice(i, i + DELETE_LIMIT));
}

export async function deleteImage(bucket: R2Bucket, key: string | null | undefined): Promise<void> {
  if (key && isMediaKey(key)) await bucket.delete(key);
}
