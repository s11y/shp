import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { z } from "zod";
import { requirePermission } from "../../src/auth/operator";
import { purgePublicPage } from "../../src/cache/public-page";
import { createDb, getHomePage, getThemeSettings, saveThemeSettings } from "../../src/db/repo";
import type { Section } from "../../src/domain/section";
import {
  Background,
  BUTTON_FILLS,
  BUTTON_SHAPES,
  type ButtonFill,
  type ButtonShape,
  DEFAULT_BACKGROUND_DIM,
  DEFAULT_THEME,
  FONT_KEYS,
  type FontKey,
  MAX_BACKGROUND_DIM,
  THEME_KEYS,
  ThemeKey,
  ThemeSettings,
} from "../../src/domain/theme";
import { checkImage, deleteImage, putImage } from "../../src/storage/r2";
import { rejected, saved, useFlash, type FieldErrors } from "../admin/flash";
import { ImagePicker, useImagePick } from "../admin/image-picker";
import { Icon } from "../admin/list-row";
import { focusRing, PageHeader, textButton } from "../admin/ui";
import { resizeBackground } from "../lib/resize-image";
import { mediaPath } from "../storefront/media";
import { THEMES } from "../themes";
import { PreviewFrame, WithPreview } from "../components/preview";
import { FONTS, sampleFontsHref, sampleFontStyle } from "../themes/fonts";
import { rootProps, ThemedPage } from "../themes/themed-page";
import type { Route } from "./+types/admin.theme";

const PAGE_WIDTH = 390;
const THUMB_HEIGHT = 460;
const THEME_OWN = "テーマの標準";
const FONT_SAMPLE = "あア亜 Aa";
const SHAPE_LABELS: Record<ButtonShape, string> = { pill: "丸", rounded: "角丸", square: "四角" };
const FILL_LABELS: Record<ButtonFill, string> = { solid: "塗りつぶし", outline: "枠線だけ", shadow: "影つき" };
const SAMPLE_LINK: Extract<Section, { type: "blocks" }> = {
  type: "blocks",
  blocks: [{ kind: "link", id: "sample", label: "ボタン", url: "https://example.com" }],
};

const ThemeForm = z.object({
  themeKey: ThemeKey,
  dim: Background.shape.dim,
  font: ThemeSettings.shape.font,
  buttonShape: ThemeSettings.shape.buttonShape,
  buttonFill: ThemeSettings.shape.buttonFill,
});

// Draws the page at phone width and scales it down to whatever width the card has.
function Thumbnail({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / PAGE_WIDTH));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={box}
      aria-hidden="true"
      inert
      className="w-full overflow-hidden rounded-lg border border-[#e5e5e5]"
      style={{ aspectRatio: `${PAGE_WIDTH} / ${THUMB_HEIGHT}` }}
    >
      <div
        style={{
          width: PAGE_WIDTH,
          height: THUMB_HEIGHT,
          transform: `scale(${scale ?? 0})`,
          transformOrigin: "top left",
          visibility: scale === null ? "hidden" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}

// One link drawn by the theme itself, so that the sample is what the public page shows.
function ButtonSample({ themeKey, settings }: { themeKey: ThemeKey; settings: ThemeSettings }) {
  const { Page, Sections } = THEMES[themeKey];
  return (
    <div aria-hidden="true" inert className="sk-sample w-full overflow-hidden rounded-lg border border-[#e5e5e5]">
      <Page embedded rootProps={rootProps(settings)}>
        <Sections.blocks section={SAMPLE_LINK} />
      </Page>
    </div>
  );
}

// A row of one button setting. The first choice, undefined, is the theme's own.
function ButtonChoice<T extends ButtonShape | ButtonFill>({
  title,
  name,
  options,
  labels,
  value,
  onChange,
  sample,
  errors,
}: {
  title: string;
  name: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  sample: (option: T | undefined) => ReactNode;
  errors?: string[];
}) {
  return (
    <fieldset className="min-w-0 not-first:mt-4">
      <legend className="text-[13px] font-semibold">{title}</legend>
      <div className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
        {[undefined, ...options].map((option) => (
          <label key={option ?? ""} className={`${choice} gap-2 bg-[#f5f5f5] text-center`}>
            <input type="radio" name={name} value={option ?? ""} checked={value === option} onChange={() => onChange(option)} className="sr-only" />
            {sample(option)}
            <span className="text-sm">{option ? labels[option] : THEME_OWN}</span>
          </label>
        ))}
      </div>
      {errors ? <p className="mt-2 text-sm text-red-700">{errors.join(" ")}</p> : null}
    </fieldset>
  );
}

// An optional setting, closed to its name and current value. One opens at a time. A closed one still posts its fields.
function Tuning({ title, value, invalid, children }: { title: string; value: string; invalid: boolean; children: ReactNode }) {
  return (
    <details name="tuning" open={invalid} className="group rounded-xl border border-[#e5e5e5] bg-white open:border-[#111111]">
      <summary className={`flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-5 [&::-webkit-details-marker]:hidden ${focusRing}`}>
        <span className="flex-1 text-[15px] font-bold">{title}</span>
        <span className="min-w-0 truncate text-[13px] text-[#666666]">{value}</span>
        <span className="text-[#666666] group-open:rotate-180">
          <Icon d="M6 9l6 6 6-6" />
        </span>
      </summary>
      <div className="px-5 pt-1 pb-5">{children}</div>
    </details>
  );
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requirePermission(request, env, "editSite");
  const db = createDb(env.DB);
  const [page, theme] = await Promise.all([getHomePage(db, studioId), getThemeSettings(db, studioId)]);
  return {
    sections: page?.sections ?? [],
    theme: theme ? { themeKey: theme.themeKey, settings: theme.settings } : DEFAULT_THEME,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env;
  const { studioId } = await requirePermission(request, env, "editSite");
  const form = await request.formData();
  const db = createDb(env.DB);
  // The current key comes from the database, never from the client.
  const settings = (await getThemeSettings(db, studioId))?.settings;
  const current = settings?.background;

  // A form without the field keeps the saved choice. The empty value is the choice of the theme's own.
  const chosen = (name: "font" | "buttonShape" | "buttonFill") =>
    form.has(name) ? String(form.get(name)) || undefined : settings?.[name];

  const errors: FieldErrors = {};
  const parsed = ThemeForm.safeParse({
    themeKey: String(form.get("themeKey") ?? ""),
    dim: form.has("dim") ? Number(form.get("dim")) : (current?.dim ?? DEFAULT_BACKGROUND_DIM),
    font: chosen("font"),
    buttonShape: chosen("buttonShape"),
    buttonFill: chosen("buttonFill"),
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) (errors[String(issue.path.at(-1))] ??= []).push(issue.message);
  }
  const upload = form.get("background");
  const checked = upload instanceof File && upload.size > 0 ? await checkImage(upload) : null;
  if (checked && !checked.ok) errors.background = [checked.error];
  if (!parsed.success || Object.keys(errors).length > 0) return rejected(errors);

  const { themeKey, dim, ...choices } = parsed.data;
  const newKey = checked?.ok ? await putImage(env.MEDIA, "backgrounds", checked) : null;
  const key = newKey ?? (form.has("removeBackground") ? undefined : current?.key);
  try {
    await saveThemeSettings(db, studioId, {
      themeKey,
      settings: { background: key ? { key, dim } : undefined, ...choices },
    });
  } catch (error) {
    await deleteImage(env.MEDIA, newKey);
    throw error;
  }
  // Same single-origin purge as the profile save.
  await purgePublicPage(request.url);
  // Last, so that neither the saved settings nor the cached page points at a deleted object.
  if (current && current.key !== key) await deleteImage(env.MEDIA, current.key);
  return saved();
}

// relative: the hidden radios are absolute, and would otherwise escape a scrolling row.
const choice =
  "relative flex min-w-0 cursor-pointer flex-col items-center rounded-xl border border-[#e5e5e5] p-3 has-[:checked]:border-[#111111] has-[:checked]:ring-1 has-[:checked]:ring-[#111111] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#111111]";

export default function AdminTheme({ loaderData, actionData }: Route.ComponentProps) {
  const { sections } = loaderData;
  const [themeKey, setThemeKey] = useState<ThemeKey>(loaderData.theme.themeKey);
  const [font, setFont] = useState<FontKey | undefined>(loaderData.theme.settings.font);
  const [buttonShape, setButtonShape] = useState(loaderData.theme.settings.buttonShape);
  const [buttonFill, setButtonFill] = useState(loaderData.theme.settings.buttonFill);
  // The choices not yet saved, which the previews draw with.
  const settings: ThemeSettings = { font, buttonShape, buttonFill };
  const savedBackground = loaderData.theme.settings.background;
  const image = useImagePick(resizeBackground);
  const [removing, setRemoving] = useState(false);
  const [dim, setDim] = useState(savedBackground?.dim ?? DEFAULT_BACKGROUND_DIM);
  const imageSrc = image.picked?.url ?? (savedBackground && !removing ? mediaPath(savedBackground.key) : null);
  const background = imageSrc ? { src: imageSrc, dim } : null;
  const dirty =
    themeKey !== loaderData.theme.themeKey ||
    font !== loaderData.theme.settings.font ||
    buttonShape !== loaderData.theme.settings.buttonShape ||
    buttonFill !== loaderData.theme.settings.buttonFill ||
    image.picked !== null ||
    removing ||
    (savedBackground !== undefined && dim !== savedBackground.dim);
  const saving = useNavigation().state !== "idle";
  const errors: FieldErrors = actionData?.errors ?? {};
  useFlash(actionData?.flash);

  // A successful save makes the picked file the saved one.
  useEffect(() => {
    if (!actionData?.ok) return;
    image.clear();
    setRemoving(false);
  }, [actionData]);

  const resetTuning = () => {
    setFont(undefined);
    setButtonShape(undefined);
    setButtonFill(undefined);
  };

  // On a small screen the themes scroll sideways, and the chosen one may start out of sight.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>("label:has(:checked)");
    if (chosen) strip.current!.scrollLeft = chosen.offsetLeft - strip.current!.offsetLeft;
  }, []);

  const onBackgroundPick = async (file: File | undefined) => {
    await image.pick(file);
    if (file) setRemoving(false);
  };

  return (
    <Form method="post" encType="multipart/form-data" noValidate className="flex flex-col gap-6">
      <PageHeader title="テーマ" dirty={dirty} saving={saving} disabled={image.resizing} />

      <WithPreview preview={<PreviewFrame theme={{ themeKey, settings }} sections={sections} background={background} />}>
        <div className="flex flex-col gap-3">
          <fieldset className="min-w-0">
            <legend className="sr-only">テーマ</legend>
            <div
              ref={strip}
              className="-m-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto p-1 pb-3 md:grid md:grid-cols-[repeat(auto-fill,minmax(130px,1fr))] md:overflow-visible md:pb-1"
            >
              {THEME_KEYS.map((key) => (
                <label key={key} className={`${choice} gap-3 bg-white max-md:w-32 max-md:shrink-0 max-md:snap-start`}>
                  <input
                    type="radio"
                    name="themeKey"
                    value={key}
                    checked={themeKey === key}
                    onChange={() => setThemeKey(key)}
                    className="sr-only"
                  />
                  <Thumbnail>
                    <ThemedPage theme={{ themeKey: key, settings }} sections={sections} background={background} embedded />
                  </Thumbnail>
                  <span className="text-sm font-medium">{THEMES[key].label}</span>
                </label>
              ))}
            </div>
            {errors.themeKey ? <p className="mt-2 text-sm text-red-700">{errors.themeKey.join(" ")}</p> : null}
          </fieldset>

          <div className="mt-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3">
            <h2 className="text-[13px] font-semibold text-[#555555]">細かく変える（変えなくても使えます）</h2>
            {font || buttonShape || buttonFill ? (
              <button type="button" className={textButton} onClick={resetTuning}>
                フォントとボタンを標準に戻す
              </button>
            ) : null}
          </div>
          <Tuning title="フォント" value={font ? FONTS[font].label : THEME_OWN} invalid={Boolean(errors.font)}>
            <fieldset className="min-w-0">
              <legend className="sr-only">フォント</legend>
              <link rel="stylesheet" href={sampleFontsHref(FONT_SAMPLE)} precedence="default" />
              <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
                <label className={`${choice} min-h-24 bg-[#f5f5f5] justify-center text-center`}>
                  <input type="radio" name="font" value="" checked={font === undefined} onChange={() => setFont(undefined)} className="sr-only" />
                  <span className="text-sm font-medium">{THEME_OWN}</span>
                </label>
                {FONT_KEYS.map((key) => (
                  <label key={key} className={`${choice} min-h-24 bg-[#f5f5f5] justify-center gap-1 text-center`}>
                    <input type="radio" name="font" value={key} checked={font === key} onChange={() => setFont(key)} className="sr-only" />
                    <span aria-hidden="true" className="text-2xl whitespace-nowrap" style={sampleFontStyle(FONTS[key])}>
                      {FONT_SAMPLE}
                    </span>
                    <span className="text-sm">{FONTS[key].label}</span>
                  </label>
                ))}
              </div>
              {errors.font ? <p className="mt-2 text-sm text-red-700">{errors.font.join(" ")}</p> : null}
            </fieldset>
          </Tuning>
          <Tuning
            title="ボタン"
            value={[buttonShape && SHAPE_LABELS[buttonShape], buttonFill && FILL_LABELS[buttonFill]].filter(Boolean).join("・") || THEME_OWN}
            invalid={Boolean(errors.buttonShape || errors.buttonFill)}
          >
            <ButtonChoice
              title="形"
              name="buttonShape"
              options={BUTTON_SHAPES}
              labels={SHAPE_LABELS}
              value={buttonShape}
              onChange={setButtonShape}
              sample={(option) => <ButtonSample themeKey={themeKey} settings={{ ...settings, buttonShape: option }} />}
              errors={errors.buttonShape}
            />
            <ButtonChoice
              title="塗り"
              name="buttonFill"
              options={BUTTON_FILLS}
              labels={FILL_LABELS}
              value={buttonFill}
              onChange={setButtonFill}
              sample={(option) => <ButtonSample themeKey={themeKey} settings={{ ...settings, buttonFill: option }} />}
              errors={errors.buttonFill}
            />
          </Tuning>
          <Tuning title="背景画像" value={imageSrc ? "あり" : "なし"} invalid={Boolean(errors.background || errors.dim)}>
            <div>
              <ImagePicker
                id="background"
                name="background"
                label="背景画像"
                shape="square"
                filled={Boolean(imageSrc)}
                preview={imageSrc ? <img src={imageSrc} alt="" width={96} height={96} className="block size-24 object-cover" /> : <span className="block size-24 bg-[#eeeeee]" />}
                action={
                  imageSrc
                    ? {
                        kind: "remove",
                        onClick: () => {
                          image.clear();
                          setRemoving(Boolean(savedBackground));
                        },
                      }
                    : removing
                      ? { kind: "undo", onClick: () => setRemoving(false) }
                      : undefined
                }
                errors={errors.background}
                inputRef={image.inputRef}
                onPick={onBackgroundPick}
              />
              {removing ? <input type="hidden" name="removeBackground" value="1" /> : null}
            </div>
            {imageSrc ? (
              <label className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                <span>暗さ</span>
                <input
                  type="range"
                  name="dim"
                  min={0}
                  max={MAX_BACKGROUND_DIM}
                  step={1}
                  value={dim}
                  aria-valuetext={`${dim}%`}
                  onChange={(e) => setDim(Number(e.target.value))}
                  className="min-w-0 flex-1 accent-[#111111]"
                />
                <code className="w-10 text-right text-[#666666]">{dim}%</code>
              </label>
            ) : null}
            {errors.dim ? <p className="mt-2 text-sm text-red-700">{errors.dim.join(" ")}</p> : null}
          </Tuning>
        </div>
      </WithPreview>
    </Form>
  );
}
