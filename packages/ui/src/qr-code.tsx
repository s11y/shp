import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { BRAND_BADGES, type BrandKey } from "./brand-logos.ts";
import { ColorField } from "./color-field.tsx";
import { CopyIconButton } from "./copy.tsx";
import { Button, Card, ErrorNote, FieldError, IconButton, ICONS, TextField } from "./index.tsx";

/** Measured in squares of the code. */
type Area = { x: number; y: number; width: number; height: number };

type QrCodeProps = {
  /** The width and height of `path`, blank edge included. */
  size: number;
  /** The dark squares, one unit each. */
  path: string;
  /** The part in the middle that a logo may cover, a square. Scanners must be able to do without it, and without `textArea`. */
  logoArea: Area;
  /** The part in the middle that text may cover. */
  textArea: Area;
  /** What the code opens, for a screen reader. */
  label: string;
  /** The downloaded file's name, without `.png`. */
  fileName: string;
  /** The logo in the middle until another choice is made. None when left out. */
  initialBrand?: BrandKey;
};

type Middle =
  | { kind: "none" }
  | { kind: "brand"; url: string }
  | { kind: "text"; text: string }
  | { kind: "image"; canvas: HTMLCanvasElement; url: string };

type Code = Pick<QrCodeProps, "size" | "path" | "logoArea" | "textArea">;
type Design = { dots: string; background: string; middle: Middle; textColor: string; caption: string; captionColor: string };
/** A picture laid over the code. */
type Overlay = Area & { canvas: HTMLCanvasElement };

const BLACK = "#000000";
const WHITE = "#ffffff";
const PIXELS = 512;
/** The edge around a logo or a letter in the middle, in squares of the code. */
const EDGE = 0.5;
/** The height of the strip under the code that the caption is in, and of its letters, in squares of the code. */
const CAPTION = { strip: 6, letters: 4 };
const LINE_HEIGHT = 1.1;

/** Relative luminance as WCAG defines it, of a `#rrggbb` colour. */
function luminance(color: string) {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const value = parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Dark dots on a light background only. Below a contrast ratio of 3.6, jsQR misses some codes. */
export const readable = (dots: string, background: string) => (luminance(background) + 0.05) / (luminance(dots) + 0.05) >= 3.6;

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  draw(context);
  return canvas;
}

async function loadImage(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function readImage(file: File): Promise<Middle> {
  const source = URL.createObjectURL(file);
  try {
    const image = await loadImage(source);
    // An SVG may have no size of its own.
    const [width, height] = [image.naturalWidth || PIXELS, image.naturalHeight || PIXELS];
    const scale = PIXELS / Math.max(width, height);
    const canvas = paint(Math.max(1, width * scale), Math.max(1, height * scale), (context) => context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height));
    return { kind: "image", canvas, url: canvas.toDataURL() };
  } finally {
    URL.revokeObjectURL(source);
  }
}

const font = (pixels: number, weight: number) => `${weight} ${pixels}px "Noto Sans JP", Inter, sans-serif`;
// The web font comes in parts, loaded as they are used. If one cannot be, the fallback is drawn.
const loadFont = (text: string, weight: number) => document.fonts.load(font(100, weight), text).catch(() => {});

/** A round plate in the background's colour, with a picture on it. `across` is the part of the picture that fills the width of the plate. */
function onPlate(picture: HTMLImageElement | HTMLCanvasElement, across: number, { background }: Design, area: Area): Overlay {
  const canvas = paint(PIXELS, PIXELS, (context) => {
    context.translate(PIXELS / 2, PIXELS / 2);
    context.fillStyle = background;
    context.arc(0, 0, PIXELS / 2, 0, 2 * Math.PI);
    context.fill();
    const scale = (PIXELS * (1 - (2 * EDGE) / area.width)) / across;
    context.scale(scale, scale);
    context.drawImage(picture, -picture.width / 2, -picture.height / 2);
  });
  return { ...area, canvas };
}

/** As large as fits, with an edge in the background's colour around the letters. */
async function drawText(text: string, { textColor, background }: Design, area: Area): Promise<Overlay | null> {
  const [first, ...rest] = text.trim().split(/\s+/) as [string, ...string[]];
  if (!first) return null;
  const lines = rest.length ? [first, rest.join(" ")] : [first];
  await loadFont(text, 700);
  const scale = (2 * PIXELS) / area.width;
  const canvas = paint(area.width * scale, area.height * scale, (context) => {
    context.font = font(100, 700);
    const measured = lines.map((line) => context.measureText(line));
    const top = measured[0]!.actualBoundingBoxAscent;
    const height = top + 100 * LINE_HEIGHT * (lines.length - 1) + measured.at(-1)!.actualBoundingBoxDescent;
    const fit = Math.min((area.width - 2 * EDGE) / Math.max(...measured.map((line) => line.width)), (area.height - 2 * EDGE) / height) * scale;
    context.translate((area.width * scale) / 2, (area.height * scale) / 2);
    context.font = font(100 * fit, 700);
    context.textAlign = "center";
    context.lineJoin = "round";
    context.lineWidth = 2 * EDGE * scale;
    context.strokeStyle = background;
    context.fillStyle = textColor;
    const at = (line: number) => (top - height / 2 + 100 * LINE_HEIGHT * line) * fit;
    lines.forEach((line, i) => context.strokeText(line, 0, at(i)));
    lines.forEach((line, i) => context.fillText(line, 0, at(i)));
  });
  return { ...area, canvas };
}

async function drawMiddle(design: Design, { logoArea, textArea }: Code): Promise<Overlay | null> {
  const { middle } = design;
  switch (middle.kind) {
    case "none":
      return null;
    case "text":
      return drawText(middle.text, design, textArea);
    case "image":
      // Its corners reach the edge of the plate.
      return onPlate(middle.canvas, Math.hypot(middle.canvas.width, middle.canvas.height), design, logoArea);
    case "brand": {
      const badge = await loadImage(middle.url);
      return onPlate(badge, badge.naturalWidth, design, logoArea);
    }
  }
}

const stripHeight = ({ caption }: Design) => (caption.trim() ? CAPTION.strip : 0);

async function drawCaption(design: Design, size: number): Promise<Overlay | null> {
  const text = design.caption.trim();
  if (!text) return null;
  await loadFont(text, 500);
  const scale = (2 * PIXELS) / size;
  const canvas = paint(size * scale, CAPTION.strip * scale, (context) => {
    context.font = font(CAPTION.letters * scale, 500);
    context.fillStyle = design.captionColor;
    context.textAlign = "center";
    context.textBaseline = "middle";
    // Up against the blank edge of the code. Text that is too long is made smaller.
    const fit = Math.min(1, ((size - 2) * scale) / context.measureText(text).width);
    context.font = font(CAPTION.letters * scale * fit, 500);
    context.fillText(text, (size * scale) / 2, (CAPTION.letters / 2) * scale);
  });
  return { canvas, x: 0, y: size, width: size, height: CAPTION.strip };
}

async function drawOverlays(design: Design, code: Code) {
  const drawn = await Promise.all([drawMiddle(design, code), drawCaption(design, code.size)]);
  return drawn.filter((overlay) => overlay !== null);
}

async function png(design: Design, code: Code): Promise<Blob> {
  const { size, path } = code;
  const overlays = await drawOverlays(design, code);
  // A whole number of pixels per square keeps the edges sharp. About 1000px is enough to print.
  const scale = Math.ceil(1000 / size);
  const canvas = paint(size * scale, (size + stripHeight(design)) * scale, (context) => {
    context.fillStyle = design.background;
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
    context.scale(scale, scale);
    context.fillStyle = design.dots;
    context.fill(new Path2D(path));
    for (const { canvas, x, y, width, height } of overlays) context.drawImage(canvas, x, y, width, height);
  });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image was made"))), "image/png"));
}

/** A card with a QR code to copy or download as an image, and settings for its colours, what goes in the middle and the text below. A picked image never leaves the browser. */
export function QrCode({ label, fileName, initialBrand, ...code }: QrCodeProps) {
  const { size, path } = code;
  const [design, setDesign] = useState<Design>(() => {
    const badge = BRAND_BADGES.find(({ key }) => key === initialBrand);
    return { dots: BLACK, background: WHITE, middle: badge ? { kind: "brand", url: badge.url } : { kind: "none" }, textColor: BLACK, caption: "", captionColor: BLACK };
  });
  const [preview, setPreview] = useState<(Omit<Overlay, "canvas"> & { url: string })[]>([]);
  const [imageFailed, setImageFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const { dots, background, middle, caption } = design;
  const change = (part: Partial<Design>) => setDesign((now) => ({ ...now, ...part }));

  useEffect(() => {
    let stale = false;
    drawOverlays(design, code).then((drawn) => {
      if (!stale) setPreview(drawn.map(({ canvas, ...place }) => ({ ...place, url: canvas.toDataURL() })));
    });
    return () => {
      stale = true;
    };
    // The path tells one code from another.
  }, [design, path]);

  const choose = (next: Middle) => {
    change({ middle: next });
    setImageFailed(false);
  };
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      choose(await readImage(file));
    } catch {
      setImageFailed(true);
    }
    // So that the same file can be picked again.
    input.value = "";
  };
  const save = async () => {
    try {
      const url = URL.createObjectURL(await png(design, code));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${fileName}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  };

  const colorField = (key: "dots" | "background" | "textColor" | "captionColor", name: string, defaultColor: string, warning?: string) => (
    <ColorField label={name} name={name} color={design[key] === defaultColor ? undefined : design[key]} defaultColor={defaultColor} warning={warning} onChange={(color) => change({ [key]: color ?? defaultColor })} />
  );
  const tile = (name: string, pressed: boolean, onClick: () => void, face: ReactNode) => (
    <Button key={name} variant="bare" className="ui-qr-tile" aria-label={name} title={name} aria-pressed={pressed} onClick={onClick}>
      {face}
    </Button>
  );
  return (
    <Card
      title="QRコード"
      action={
        <div className="ui-qr-actions">
          <CopyIconButton label="QRコードをコピー" title="画像をコピー" png={() => png(design, code)} />
          <IconButton icon={ICONS.download} label="QRコードをダウンロード" title="ダウンロード" onClick={save} />
        </div>
      }
    >
      <ErrorNote>{saveFailed && "ダウンロードできませんでした。もう一度お試しください"}</ErrorNote>
      <div className="ui-qr">
        <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size + stripHeight(design)}`} shapeRendering="crispEdges" style={{ background, fill: dots }}>
          <path d={path} />
          {preview.map(({ url, ...place }) => <image key={place.y} href={url} {...place} />)}
        </svg>
        <div className="ui-qr-settings">
          {colorField("dots", "QRコードの色", BLACK, readable(dots, background) ? undefined : "読み取れないことがあります。QRコードの色を濃くするか、背景の色を薄くしてください")}
          {colorField("background", "背景の色", WHITE)}
          <div className="ui-field">
            <span id={`${id}-middle`} className="ui-label">ロゴ・文字（任意）</span>
            <div role="group" aria-labelledby={`${id}-middle`} className="ui-qr-tiles">
              {tile("なし", middle.kind === "none", () => choose({ kind: "none" }), "なし")}
              {BRAND_BADGES.map(({ key, name, url }) => tile(name, middle.kind === "brand" && middle.url === url, () => choose({ kind: "brand", url }), <img key={key} src={url} alt="" />))}
              {tile("文字", middle.kind === "text", () => middle.kind !== "text" && choose({ kind: "text", text: "" }), "文字")}
              {tile("画像", middle.kind === "image", () => picker.current?.click(), middle.kind === "image" ? <img src={middle.url} alt="" /> : "画像")}
            </div>
            <input ref={picker} type="file" accept="image/*" hidden onChange={pick} />
            <FieldError errors={imageFailed ? ["この画像は読み込めませんでした。PNG や JPEG の画像を選んでください"] : undefined} />
          </div>
          {middle.kind === "text" && (
            <>
              <TextField id={`${id}-text`} name="qr-text" label="文字" hint="8文字まで。空白を入れると改行します" placeholder="例：SALE" maxLength={8} value={middle.text} onChange={(event) => choose({ kind: "text", text: event.target.value })} />
              {colorField("textColor", "文字の色", BLACK)}
            </>
          )}
          <TextField id={`${id}-caption`} name="qr-caption" label="キャプション（任意）" placeholder="例：SNS用" maxLength={20} value={caption} onChange={(event) => change({ caption: event.target.value })} />
          {caption.trim() && colorField("captionColor", "キャプションの色", BLACK)}
          <p className="ui-hint">画面を開き直すと、QRコードの設定は消えます</p>
        </div>
      </div>
    </Card>
  );
}
