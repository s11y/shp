const QUALITY = 0.85;

type Target = { name: string; maxSize: number; square: boolean };

// Scales the long edge down to maxSize (after a center crop when square) and encodes WebP.
// Animated GIFs become a still frame. Returns the original file when the browser cannot decode or
// encode it, so the server still gets an upload.
async function resizeImage(file: File, { name, maxSize, square }: Target): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const side = Math.min(bitmap.width, bitmap.height);
    const [width, height] = square ? [side, side] : [bitmap.width, bitmap.height];
    const scale = Math.min(1, maxSize / Math.max(width, height));
    const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      bitmap,
      (bitmap.width - width) / 2,
      (bitmap.height - height) / 2,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
    // Browsers that cannot encode WebP fall back to PNG, which can be larger than the original.
    if (blob.type !== "image/webp" || blob.size >= file.size) return file;
    return new File([blob], name, { type: "image/webp" });
  } catch {
    return file;
  }
}

export const resizeAvatar = (file: File) => resizeImage(file, { name: "avatar.webp", maxSize: 512, square: true });

export const resizeBackground = (file: File) =>
  resizeImage(file, { name: "background.webp", maxSize: 1920, square: false });

// One upload serves both the small and the large layout, so it is sized for the large one and cropped by CSS.
export const resizeBlockImage = (file: File) => resizeImage(file, { name: "image.webp", maxSize: 1280, square: false });

// As wide as the page's column on a dense phone screen.
export const resizeCover = (file: File) => resizeImage(file, { name: "cover.webp", maxSize: 1920, square: false });
