import { useId, useRef, useState, type ChangeEvent } from "react";
import { CopyIconButton } from "./copy.tsx";
import { Button, Card, ErrorNote, Field, Icon, IconButton, ICONS } from "./index.tsx";

type QrCodeProps = {
  /** The width and height of `path`, blank edge included. */
  size: number;
  /** The dark squares, one unit each. */
  path: string;
  /** The square in the middle that a logo may cover. Scanners must be able to do without it. */
  logoArea: { at: number; size: number };
  /** What the code opens, for a screen reader. */
  label: string;
  /** The downloaded file's name, without `.png`. */
  fileName: string;
};

type Logo = { canvas: HTMLCanvasElement; url: string };

const LOGO_PIXELS = 512;
/** The white edge around a logo, in squares of the code. */
const LOGO_EDGE = 0.5;

/** Fits an image of any shape into a transparent square. */
async function readLogo(file: File): Promise<Logo> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    // An SVG may have no size of its own.
    const [width, height] = [image.naturalWidth || LOGO_PIXELS, image.naturalHeight || LOGO_PIXELS];
    const scale = LOGO_PIXELS / Math.max(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = LOGO_PIXELS;
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, (LOGO_PIXELS - width * scale) / 2, (LOGO_PIXELS - height * scale) / 2, width * scale, height * scale);
    return { canvas, url: canvas.toDataURL() };
  } finally {
    URL.revokeObjectURL(source);
  }
}

async function png({ size, path, logoArea }: Pick<QrCodeProps, "size" | "path" | "logoArea">, logo: Logo | null): Promise<Blob> {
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
  if (logo) {
    context.fillStyle = "#fff";
    context.fillRect(logoArea.at, logoArea.at, logoArea.size, logoArea.size);
    context.imageSmoothingQuality = "high";
    context.drawImage(logo.canvas, logoArea.at + LOGO_EDGE, logoArea.at + LOGO_EDGE, logoArea.size - 2 * LOGO_EDGE, logoArea.size - 2 * LOGO_EDGE);
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image was made"))), "image/png"));
}

/** A card with a QR code to copy or download as an image, and a setting to put a logo in the middle. The logo never leaves the browser. */
export function QrCode({ label, fileName, ...code }: QrCodeProps) {
  const { size, path, logoArea } = code;
  const [logo, setLogo] = useState<Logo | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const logoId = useId();
  const picker = useRef<HTMLInputElement>(null);

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      setLogo(await readLogo(file));
      setLogoFailed(false);
    } catch {
      setLogoFailed(true);
    }
    // So that the same file can be picked again.
    input.value = "";
  };
  const remove = () => {
    setLogo(null);
    setLogoFailed(false);
  };
  const save = async () => {
    try {
      const url = URL.createObjectURL(await png(code, logo));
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
  return (
    <Card
      title="QRコード"
      action={
        <div className="ui-qr-actions">
          <CopyIconButton label="QRコードをコピー" title="画像をコピー" png={() => png(code, logo)} />
          <IconButton icon={ICONS.download} label="QRコードをダウンロード" title="ダウンロード" onClick={save} />
        </div>
      }
    >
      <ErrorNote>{saveFailed && "ダウンロードできませんでした。もう一度お試しください"}</ErrorNote>
      <div className="ui-qr">
        <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
          <path d={path} />
          {logo && (
            <>
              <rect x={logoArea.at} y={logoArea.at} width={logoArea.size} height={logoArea.size} fill="#fff" />
              <image href={logo.url} x={logoArea.at + LOGO_EDGE} y={logoArea.at + LOGO_EDGE} width={logoArea.size - 2 * LOGO_EDGE} height={logoArea.size - 2 * LOGO_EDGE} />
            </>
          )}
        </svg>
        <Field
          id={logoId}
          label="ロゴ（任意）"
          hint="QRコードの真ん中に入ります。画面を開き直すと消えます"
          errors={logoFailed ? ["この画像は読み込めませんでした。PNG や JPEG の画像を選んでください"] : undefined}
          control={(tie) => (
            <div className="ui-qr-logo">
              <Button variant="bare" className={logo ? "ui-qr-pick ui-qr-picked" : "ui-qr-pick"} title={logo ? "ロゴを変える" : "ロゴを選ぶ"} onClick={() => picker.current?.click()} {...tie}>
                {logo ? <img src={logo.url} alt="選んだロゴ" /> : <Icon d={ICONS.plus} />}
              </Button>
              {logo && <IconButton variant="danger" icon={ICONS.trash} label="ロゴを外す" onClick={remove} />}
              <input ref={picker} type="file" accept="image/*" hidden onChange={pick} />
            </div>
          )}
        />
      </div>
    </Card>
  );
}
