import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { BRAND_LOGOS } from "./brand-logos.ts";
import { CopyIconButton } from "./copy.tsx";
import { Button, Card, ErrorNote, Field, FieldError, IconButton, ICONS, Input, TextField } from "./index.tsx";

type QrCodeProps = {
  /** The width and height of `path`, blank edge included. */
  size: number;
  /** The dark squares, one unit each. */
  path: string;
  /** The square in the middle that may be covered. Scanners must be able to do without it. */
  logoArea: { at: number; size: number };
  /** What the code opens, for a screen reader. */
  label: string;
  /** The downloaded file's name, without `.png`. */
  fileName: string;
};

type Middle =
  | { kind: "none" }
  | { kind: "brand"; brand: keyof typeof BRAND_LOGOS }
  | { kind: "text"; text: string }
  | { kind: "image"; canvas: HTMLCanvasElement };

type Logo = { canvas: HTMLCanvasElement; url: string };
type Colors = { dots: string; background: string };

const DEFAULT_COLORS: Colors = { dots: "#000000", background: "#ffffff" };
const LOGO_PIXELS = 512;
/** The edge around a logo, in squares of the code. */
const LOGO_EDGE = 0.5;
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

function square(draw: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = LOGO_PIXELS;
  draw(canvas.getContext("2d")!);
  return canvas;
}

/** Fits an image of any shape into a transparent square. */
async function readImage(file: File) {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    // An SVG may have no size of its own.
    const [width, height] = [image.naturalWidth || LOGO_PIXELS, image.naturalHeight || LOGO_PIXELS];
    const scale = LOGO_PIXELS / Math.max(width, height);
    return square((context) => {
      context.imageSmoothingQuality = "high";
      context.drawImage(image, (LOGO_PIXELS - width * scale) / 2, (LOGO_PIXELS - height * scale) / 2, width * scale, height * scale);
    });
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function drawText(text: string, color: string) {
  const [first, ...rest] = text.trim().split(/\s+/) as [string, ...string[]];
  const lines = rest.length ? [first, rest.join(" ")] : [first];
  const font = (pixels: number) => `700 ${pixels}px "Noto Sans JP", Inter, sans-serif`;
  // The web font comes in parts, loaded as they are used. If one cannot be, the fallback is drawn.
  await document.fonts.load(font(100), text).catch(() => {});
  return square((context) => {
    context.font = font(100);
    const widest = Math.max(...lines.map((line) => context.measureText(line).width));
    const pixels = LOGO_PIXELS * Math.min(100 / widest, 1 / (lines.length * LINE_HEIGHT));
    context.font = font(pixels);
    context.fillStyle = color;
    context.textAlign = "center";
    context.textBaseline = "middle";
    lines.forEach((line, i) => context.fillText(line, LOGO_PIXELS / 2, LOGO_PIXELS / 2 + (i - (lines.length - 1) / 2) * pixels * LINE_HEIGHT));
  });
}

function drawBrand({ color, path }: { color: string; path: string }) {
  return square((context) => {
    context.scale(LOGO_PIXELS / 24, LOGO_PIXELS / 24);
    context.fillStyle = color;
    context.fill(new Path2D(path));
  });
}

async function drawLogo(middle: Middle, textColor: string): Promise<Logo | null> {
  if (middle.kind === "none" || (middle.kind === "text" && !middle.text.trim())) return null;
  const canvas = middle.kind === "image" ? middle.canvas : middle.kind === "brand" ? drawBrand(BRAND_LOGOS[middle.brand]) : await drawText(middle.text, textColor);
  return { canvas, url: canvas.toDataURL() };
}

async function png({ size, path, logoArea }: Pick<QrCodeProps, "size" | "path" | "logoArea">, middle: Middle, colors: Colors): Promise<Blob> {
  const logo = await drawLogo(middle, colors.dots);
  // A whole number of pixels per square keeps the edges sharp. About 1000px is enough to print.
  const scale = Math.ceil(1000 / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const context = canvas.getContext("2d")!;
  context.fillStyle = colors.background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.fillStyle = colors.dots;
  context.fill(new Path2D(path));
  if (logo) {
    context.fillStyle = colors.background;
    context.fillRect(logoArea.at, logoArea.at, logoArea.size, logoArea.size);
    context.imageSmoothingQuality = "high";
    context.drawImage(logo.canvas, logoArea.at + LOGO_EDGE, logoArea.at + LOGO_EDGE, logoArea.size - 2 * LOGO_EDGE, logoArea.size - 2 * LOGO_EDGE);
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image was made"))), "image/png"));
}

/** A card with a QR code to copy or download as an image, and settings for its colours and what goes in the middle. A picked image never leaves the browser. */
export function QrCode({ label, fileName, ...code }: QrCodeProps) {
  const { size, path, logoArea } = code;
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const [middle, setMiddle] = useState<Middle>({ kind: "none" });
  const [previewLogo, setPreviewLogo] = useState<Logo | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let stale = false;
    drawLogo(middle, colors.dots).then((drawn) => {
      if (!stale) setPreviewLogo(drawn);
    });
    return () => {
      stale = true;
    };
  }, [middle, colors.dots]);

  const choose = (next: Middle) => {
    setMiddle(next);
    setImageFailed(false);
  };
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      choose({ kind: "image", canvas: await readImage(file) });
    } catch {
      setImageFailed(true);
    }
    // So that the same file can be picked again.
    input.value = "";
  };
  const save = async () => {
    try {
      const url = URL.createObjectURL(await png(code, middle, colors));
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

  const unreadable = !readable(colors.dots, colors.background);
  const colorField = (key: keyof Colors, name: string) => (
    <Field
      id={`${id}-${key}`}
      label={name}
      control={(tie) => (
        <Input
          {...tie}
          type="color"
          className="ui-qr-color"
          aria-invalid={unreadable || undefined}
          aria-describedby={unreadable ? `${id}-contrast` : undefined}
          value={colors[key]}
          onChange={(event) => setColors({ ...colors, [key]: event.target.value })}
        />
      )}
    />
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
          <CopyIconButton label="QRコードをコピー" title="画像をコピー" png={() => png(code, middle, colors)} />
          <IconButton icon={ICONS.download} label="QRコードをダウンロード" title="ダウンロード" onClick={save} />
        </div>
      }
    >
      <ErrorNote>{saveFailed && "ダウンロードできませんでした。もう一度お試しください"}</ErrorNote>
      <div className="ui-qr">
        <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" style={{ background: colors.background, fill: colors.dots }}>
          <path d={path} />
          {previewLogo && (
            <>
              <rect x={logoArea.at} y={logoArea.at} width={logoArea.size} height={logoArea.size} fill={colors.background} />
              <image href={previewLogo.url} x={logoArea.at + LOGO_EDGE} y={logoArea.at + LOGO_EDGE} width={logoArea.size - 2 * LOGO_EDGE} height={logoArea.size - 2 * LOGO_EDGE} />
            </>
          )}
        </svg>
        <div className="ui-qr-settings">
          <div className="ui-field">
            <div className="ui-qr-colors">
              {colorField("dots", "QRコードの色")}
              {colorField("background", "背景の色")}
            </div>
            <FieldError id={`${id}-contrast`} errors={unreadable ? ["読み取れないことがあります。QRコードの色を濃くするか、背景の色を薄くしてください"] : undefined} />
            {(colors.dots !== DEFAULT_COLORS.dots || colors.background !== DEFAULT_COLORS.background) && (
              <Button variant="text" className="ui-qr-reset" onClick={() => setColors(DEFAULT_COLORS)}>白黒に戻す</Button>
            )}
          </div>
          <div className="ui-field">
            <span id={`${id}-middle`} className="ui-label">真ん中に入れるもの（任意）</span>
            <div role="group" aria-labelledby={`${id}-middle`} className="ui-qr-tiles">
              {tile("なし", middle.kind === "none", () => choose({ kind: "none" }), "なし")}
              {(Object.keys(BRAND_LOGOS) as (keyof typeof BRAND_LOGOS)[]).map((brand) => {
                const { name, color, path } = BRAND_LOGOS[brand];
                return tile(name, middle.kind === "brand" && middle.brand === brand, () => choose({ kind: "brand", brand }), (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill={color}><path d={path} /></svg>
                ));
              })}
              {tile("文字", middle.kind === "text", () => middle.kind !== "text" && choose({ kind: "text", text: "" }), "文字")}
              {tile("画像", middle.kind === "image", () => picker.current?.click(), middle.kind === "image" && previewLogo ? <img src={previewLogo.url} alt="" /> : "画像")}
            </div>
            <input ref={picker} type="file" accept="image/*" hidden onChange={pick} />
            <FieldError errors={imageFailed ? ["この画像は読み込めませんでした。PNG や JPEG の画像を選んでください"] : undefined} />
          </div>
          {middle.kind === "text" && (
            <TextField id={`${id}-text`} name="qr-text" label="文字" hint="8文字まで。空白を入れると改行します" maxLength={8} value={middle.text} onChange={(event) => choose({ kind: "text", text: event.target.value })} />
          )}
          <p className="ui-hint">画面を開き直すと、色と真ん中の設定は消えます</p>
        </div>
      </div>
    </Card>
  );
}
