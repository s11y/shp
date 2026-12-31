import { useState } from "react";
import { CopyButton } from "./copy.tsx";
import { Button, ErrorNote } from "./index.tsx";

type QrCodeProps = {
  /** The width and height of `path`, blank edge included. */
  size: number;
  /** The dark squares, one unit each. */
  path: string;
  /** What the code opens, for a screen reader. */
  label: string;
  /** The saved file's name, without `.png`. */
  fileName: string;
};

async function png(size: number, path: string): Promise<Blob> {
  // A whole number of pixels per square keeps the edges sharp. About 1000px is enough to print.
  const scale = Math.ceil(1000 / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.fillStyle = "#000";
  context.fill(new Path2D(path));
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image was made"))), "image/png"));
}

/** A QR code and buttons that save or copy it as an image. The app works out the squares. */
export function QrCode({ size, path, label, fileName }: QrCodeProps) {
  const [failed, setFailed] = useState(false);
  const save = async () => {
    try {
      const url = URL.createObjectURL(await png(size, path));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileName}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div className="ui-qr">
      <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"><path d={path} /></svg>
      <div className="ui-qr-actions">
        <Button onClick={save}>画像を保存</Button>
        <CopyButton label="画像をコピー" png={() => png(size, path)} />
      </div>
      <ErrorNote>{failed && "画像を保存できませんでした。もう一度お試しください"}</ErrorNote>
    </div>
  );
}
