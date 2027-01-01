import { Button, CheckField, FieldError, Icon, IconButton, ICONS, SelectField, TextArea, TextField, Tile, Tiles } from "@shp/ui";
import { AddMenu, type AddMenuItem } from "@shp/ui/add-menu";
import { useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { z } from "zod";
import { parseEmbed, type EmbedProviderId } from "../../src/domain/embed";
import {
  EmbedBlock,
  FaqBlock,
  FaqItem,
  FeedBlock,
  GalleryBlock,
  GROUP_LAYOUTS,
  GroupBlock,
  HeadingBlock,
  IMAGE_LAYOUTS,
  ImageLayout,
  LINK_ICONS,
  LinkBlock,
  linksOf,
  MapBlock,
  mapLinks,
  MAX_FAQ_ITEMS,
  MAX_GALLERY_PHOTOS,
  MAX_SLIDES,
  Slide,
  SlidesBlock,
  TextBlock,
  type Block,
  type BlockKind,
  type BlockOf,
  type GroupLayout,
} from "../../src/domain/section";
import { MAX_FEED_ITEMS } from "../../src/domain/feed";
import { isWebUrl, toLinkUrl } from "../../src/domain/link-url";
import { linkIconLabel, LinkMark } from "../storefront/icons";
import { mediaPath } from "../storefront/media";
import { contrast, readableOn } from "../themes/color";
import type { LinkLook } from "../themes/page-vars";
import type { ThemeDefinition } from "../themes/types";
import { ColorField } from "@shp/ui/color-field";
import type { FieldErrors } from "@shp/ui/flash";
import { AddImagesTile, BlockImagePicker, type ImageSlot } from "./image-picker";
import { ListRow, useFocusAfterRender, type Removal } from "./list-row";
import { OpenInBrowserField, RowChip, rowSubtitle } from "./open-in-browser";
import { ScheduleFields, scheduleSubtitle, type ScheduleMenu, type StudioClock } from "./schedule";

// What the editor holds of an image, and all the form says about it: its presence keeps the stored file or
// takes an uploaded one, its absence removes it. The key stays with the server.
type DraftImage = { layout: ImageLayout };

// A slide always has its image, stored or picked, so the form says nothing about it.
type DraftSlide = Omit<Slide, "image">;

// The kinds that hold a list of images.
type SlideKind = "slides" | "gallery";

// The period as typed. Every kind has it.
const draftPeriod = { showFrom: z.string().optional(), showUntil: z.string().optional() };

// A block while it is edited.
export type EditorBlockOf<K extends BlockKind> = K extends "link"
  ? Omit<BlockOf<"link">, "image"> & { image?: DraftImage }
  : K extends SlideKind
    ? Omit<BlockOf<K>, "slides"> & { slides: DraftSlide[] }
    : K extends "group"
      ? Omit<BlockOf<"group">, "links"> & { links: EditorBlockOf<"link">[] }
      : BlockOf<K>;
export type EditorBlock = EditorBlockOf<BlockKind>;

// The form field that uploads the image of this id.
export const imageField = (id: string) => `blockImage.${id}`;

type BlockFieldsProps<K extends BlockKind> = {
  block: EditorBlockOf<K>;
  // "blocks.2". Input names and error keys start with it.
  path: string;
  // What the row is called, to tell its choices apart for assistive technology.
  name: string;
  errors: FieldErrors;
  theme: ThemeDefinition;
  // How a link of this button color is drawn on the page.
  linkLook: (color: string | undefined) => LinkLook;
  image: (id: string) => ImageSlot;
  onChange: (change: Partial<EditorBlockOf<K>>) => void;
  // Gives every link this link's colors. Absent when they all have them already.
  shareColors?: () => void;
  // The period's fields, over the button that adds them. A link has a menu of its own in that place.
  schedule: (menu?: ScheduleMenu) => ReactNode;
  // Where a link's menu can move it.
  moves?: AddMenuItem[];
};

type BlockSpec<K extends BlockKind> = {
  label: string;
  // Path of the 24px stroke icon.
  icon: string;
  // The icon of this row, when it differs by what the block holds.
  rowIcon?: (block: EditorBlockOf<K>) => ReactNode;
  // The loose shape the form posts. The domain schema does the real validation.
  draft: z.ZodType<EditorBlockOf<K>>;
  empty: (id: string) => EditorBlockOf<K>;
  // The block as the server stores it, its image keys aside.
  stored: (block: EditorBlockOf<K>) => EditorBlockOf<K>;
  // The images the block holds now: the id each is uploaded under, and its error key under the block's.
  // A required one has to be stored already or come with the save.
  images: (block: EditorBlockOf<K>) => { id: string; path: string; required?: boolean }[];
  // The block with each image's key. An image without a key is left out.
  keyed: (block: EditorBlockOf<K>, keyOf: (id: string) => string | undefined) => BlockOf<K>;
  // Enough is filled in to draw it in the preview.
  drawable: (block: EditorBlockOf<K>) => boolean;
  // The collapsed row's first line, and what it says while that is empty.
  summary: (block: EditorBlockOf<K>) => string;
  untitled: string;
  // What the row's buttons call it. "" falls back to the kind and position.
  name: (block: EditorBlockOf<K>) => string;
  subtitle?: (block: EditorBlockOf<K>) => ReactNode;
  color?: (block: EditorBlockOf<K>, theme: ThemeDefinition) => string;
  textColor?: (block: EditorBlockOf<K>) => string | undefined;
  Fields: ComponentType<BlockFieldsProps<K>>;
};

const LAYOUTS: Record<ImageLayout, { label: string; icon: string }> = {
  thumb: { label: "小", icon: "M3 7h18v10H3zM6 10h4v4H6zM13 12h5" },
  card: { label: "大", icon: "M3 4h18v16H3zM3 14h18M8 17h8" },
};

function LayoutChoice({ label, value, onChange }: { label: string; value: ImageLayout; onChange: (layout: ImageLayout) => void }) {
  // Not the row's index path: rows move, and radios that pass through a shared name uncheck each other.
  const group = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-lg bg-fill p-1">
      {IMAGE_LAYOUTS.map((layout) => (
        <label
          key={layout}
          className="relative flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold text-soft has-checked:bg-white has-checked:text-ink has-checked:shadow-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink"
        >
          <input type="radio" name={group} value={layout} checked={value === layout} onChange={() => onChange(layout)} className="sr-only" />
          <Icon d={LAYOUTS[layout].icon} />
          {LAYOUTS[layout].label}
        </label>
      ))}
    </div>
  );
}

// What a link can do without. Each is in the menu that adds it, until the link has it.
type LinkOption = "icon" | "image" | "colors" | "pinned" | "openInBrowser";
const LINK_OPTIONS: { option: LinkOption; label: string; icon: string; fields: readonly (keyof EditorBlockOf<"link">)[] }[] = [
  { option: "icon", label: "アイコン", icon: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M8.5 14.5c1.8 2.3 5.2 2.3 7 0M9 9.5v.1M15 9.5v.1", fields: ["icon"] },
  { option: "image", label: "画像", icon: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17M15 9v.1", fields: ["image"] },
  { option: "colors", label: "色", icon: "M12 3.5c3.6 4 5.5 6.8 5.5 9.7a5.5 5.5 0 0 1-11 0c0-2.9 1.9-5.7 5.5-9.7z", fields: ["color", "textColor"] },
  { option: "pinned", label: "画面下に固定", icon: "M6 3h12v18H6zM6 16h12M10 18.5h4", fields: ["pinned"] },
  { option: "openInBrowser", label: "外部ブラウザで開く", icon: ICONS.open, fields: ["openInBrowser"] },
];

// A phone call or a mail never opens in a browser. A URL not typed yet may still be a page.
const opensInBrowser = (url: string) => !url.trim() || isWebUrl(toLinkUrl(url));

function LinkFields({ block, path, name, errors, theme, linkLook, image, onChange, shareColors, schedule, moves = [] }: BlockFieldsProps<"link">) {
  const slot = image(block.id);
  const inUse = LINK_OPTIONS.filter(
    ({ option, fields }) =>
      fields.some((field) => block[field] !== undefined || errors[`${path}.${field}`]) ||
      // A stored image that was removed can still be put back.
      (option === "image" && slot.stored),
  ).map(({ option }) => option);
  // An option stays while the row is open, so that clearing it does not take away the way back.
  const [opened, setOpened] = useState<LinkOption[]>(inUse);
  const offered = LINK_OPTIONS.filter(({ option }) => option !== "openInBrowser" || opensInBrowser(block.url));
  const shown = (option: LinkOption) => offered.some((o) => o.option === option) && (opened.includes(option) || inUse.includes(option));
  const options = useRef<HTMLDivElement>(null);
  const add = (option: LinkOption) => {
    // At once: a browser opens the file chooser only during the click.
    flushSync(() => {
      setOpened([...opened, option]);
      if (option === "openInBrowser" || option === "pinned") onChange({ [option]: true });
    });
    const control = options.current!.querySelector<HTMLElement>(`[data-option="${option}"] :is(button, input)`)!;
    control.focus();
    if (option === "image") options.current!.querySelector<HTMLElement>('[data-option="image"] input[type=file]')!.click();
  };
  const layout = block.image?.layout ?? slot.stored?.layout ?? "thumb";
  const look = linkLook(block.color);
  const hardToRead = block.textColor !== undefined && contrast(block.textColor, look.behind) < 3;
  return (
    <>
      <TextField name={`${path}.label`} label="ラベル" value={block.label} onChange={(e) => onChange({ label: e.target.value })} errors={errors[`${path}.label`]} />
      <TextField name={`${path}.url`} label="URL・電話番号・メールアドレス" inputMode="url" autoCapitalize="none" placeholder="https://" value={block.url} onChange={(e) => onChange({ url: e.target.value })} errors={errors[`${path}.url`]} />
      <div ref={options} className="contents">
        {shown("icon") ? (
          <div data-option="icon">
            <Tiles label="アイコン" name={`${name}のアイコン`} errors={errors[`${path}.icon`]}>
              <Tile label="なし" pressed={block.icon === undefined} onClick={() => onChange({ icon: undefined })}>
                なし
              </Tile>
              {LINK_ICONS.map((icon) => (
                <Tile key={icon} label={linkIconLabel(icon)} pressed={block.icon === icon} onClick={() => onChange({ icon })}>
                  <LinkMark icon={icon} />
                </Tile>
              ))}
            </Tiles>
          </div>
        ) : null}
        {shown("image") ? (
          <div data-option="image" className="flex flex-col gap-1.5">
            <span aria-hidden="true" className="text-[13px] font-semibold">
              画像
            </span>
            <BlockImagePicker
              id={`${path}.image`}
              label={`${name}の画像`}
              slot={slot}
              present={block.image !== undefined}
              errors={errors[`${path}.image`]}
              onPresence={(present) => onChange({ image: present ? { layout } : undefined })}
              beside={block.image ? <LayoutChoice label={`${name}の画像の大きさ`} value={layout} onChange={(next) => onChange({ image: { layout: next } })} /> : null}
            />
          </div>
        ) : null}
        {shown("colors") ? (
          <div data-option="colors" className="flex flex-col gap-4">
            <ColorField
              label="ボタンの色"
              name={`${name}のボタンの色`}
              color={block.color}
              defaultColor={theme.linkDefault}
              errors={errors[`${path}.color`]}
              onChange={(color) => onChange({ color })}
            />
            <ColorField
              label="文字の色"
              name={`${name}の文字の色`}
              color={block.textColor}
              defaultColor={look.text}
              warning={hardToRead ? `文字の色が${look.behind === theme.background ? "背景" : "ボタンの色"}に近く、読みにくくなります` : undefined}
              errors={errors[`${path}.textColor`]}
              onChange={(textColor) => onChange({ textColor })}
            />
            {shareColors ? (
              <Button
                variant="text"
                // Pulled left by its own padding, so that its text lines up with the labels.
                className="-ml-2.5 self-start"
                onClick={() => {
                  shareColors();
                  // This button goes away once every link has the colors.
                  options.current!.querySelector<HTMLElement>('[data-option="colors"] button')!.focus();
                }}
              >
                全ボタンに適用
              </Button>
            ) : null}
          </div>
        ) : null}
        {shown("pinned") ? (
          <div data-option="pinned" className="flex flex-col gap-1.5">
            <CheckField label="画面下に固定" name={`${path}.pinned`} checked={block.pinned ?? false} onChange={(e) => onChange({ pinned: e.target.checked || undefined })} />
            <FieldError errors={errors[`${path}.pinned`]} />
          </div>
        ) : null}
        {shown("openInBrowser") ? (
          <div data-option="openInBrowser">
            <OpenInBrowserField name={`${path}.openInBrowser`} checked={block.openInBrowser} onChange={(openInBrowser) => onChange({ openInBrowser })} />
          </div>
        ) : null}
      </div>
      {schedule((addSchedule) => {
        const items = offered.filter(({ option }) => !shown(option)).map(({ option, label, icon }) => ({ id: option as string, label, icon, onSelect: () => add(option) }));
        if (addSchedule) items.push({ id: "schedule", label: "表示期間", icon: ICONS.calendar, onSelect: addSchedule });
        items.push(...moves);
        if (items.length === 0) return null;
        return (
          <AddMenu
            items={items}
            trigger={(props) => (
              <Button data-add="options" aria-label={`${name}に設定を追加`} {...props}>
                <Icon d={ICONS.plus} />
                設定を追加
              </Button>
            )}
          />
        );
      })}
    </>
  );
}

const GROUP_LAYOUT_LABELS: Record<GroupLayout, string> = { list: "1 列", grid: "2 列" };

function GroupFields({ block, path, name, errors, onChange }: BlockFieldsProps<"group">) {
  return (
    <>
      <TextField name={`${path}.title`} label="題名（任意）" value={block.title ?? ""} onChange={(e) => onChange({ title: e.target.value })} errors={errors[`${path}.title`]} />
      <Tiles label="並べ方" name={`${name}の並べ方`}>
        {GROUP_LAYOUTS.map((layout) => (
          <Tile key={layout} label={GROUP_LAYOUT_LABELS[layout]} pressed={block.layout === layout} onClick={() => onChange({ layout })}>
            {GROUP_LAYOUT_LABELS[layout]}
          </Tile>
        ))}
      </Tiles>
    </>
  );
}

function HeadingFields({ block, path, errors, onChange }: BlockFieldsProps<"heading">) {
  return <TextField name={`${path}.text`} label="見出し" value={block.text} onChange={(e) => onChange({ text: e.target.value })} errors={errors[`${path}.text`]} />;
}

function TextFields({ block, path, errors, onChange }: BlockFieldsProps<"text">) {
  return (
    <>
      <TextArea name={`${path}.text`} label="テキスト" value={block.text} onChange={(e) => onChange({ text: e.target.value })} errors={errors[`${path}.text`]} />
      <CheckField label="コピーボタンを付ける" name={`${path}.copyable`} checked={block.copyable ?? false} onChange={(e) => onChange({ copyable: e.target.checked || undefined })} />
    </>
  );
}

// Simple marks in the icons' stroke style, to tell embed rows apart.
const PROVIDER_ICONS: Record<EmbedProviderId, string> = {
  youtube: "M3 6h18v12H3zM10 9.5l5 2.5-5 2.5z",
  spotify: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M7 9.5c3.5-1 7-.7 10 1M7.5 13c2.8-.7 5.5-.4 8 .9M8 16c2-.4 4-.2 5.8.7",
  appleMusic: "M9 18V6l11-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  soundcloud: "M3 14v4M6 12v6M9 10v8M12 18V7c4-1.5 6 1 6.5 4 3.5-.5 4 7 0 7z",
  instagram: "M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 7h.01",
};

function EmbedFields({ block, path, errors, onChange }: BlockFieldsProps<"embed">) {
  return (
    <TextField name={`${path}.url`} label="URL" type="url" placeholder="YouTube、音楽サービス、Instagram の URL" value={block.url} onChange={(e) => onChange({ url: e.target.value })} errors={errors[`${path}.url`]} />
  );
}

const slideArrow = "size-8 rounded text-soft disabled:text-faint";

// What the editor calls one image of the list and the button that adds some, and how many there may be.
const SLIDE_LISTS: Record<SlideKind, { item: string; add: string; max: number }> = {
  slides: { item: "スライド", add: "スライドの画像を追加", max: MAX_SLIDES },
  gallery: { item: "写真", add: "ギャラリーの写真を追加", max: MAX_GALLERY_PHOTOS },
};

type SlidesFieldsProps = Omit<BlockFieldsProps<SlideKind>, "onChange"> & { onChange: (change: { slides: DraftSlide[] }) => void };

function SlidesFields({ block, path, errors, image, onChange }: SlidesFieldsProps) {
  const { slides } = block;
  const { item, add: addLabel, max } = SLIDE_LISTS[block.kind];
  const focusAfterRender = useFocusAfterRender();
  const inSlide = (id: string, inner: string) => `[data-slide="${CSS.escape(id)}"] ${inner}`;
  const setSlides = (next: DraftSlide[]) => onChange({ slides: next });
  const setSlide = (id: string, change: Partial<DraftSlide>) => setSlides(slides.map((slide) => (slide.id === id ? { ...slide, ...change } : slide)));
  const move = (from: number, to: number) => {
    const next = slides.slice();
    const [slide] = next.splice(from, 1);
    next.splice(to, 0, slide!);
    const [same, other] = to < from ? ["left", "right"] : ["right", "left"];
    focusAfterRender([inSlide(slide!.id, `[data-move="${same}"]`), inSlide(slide!.id, `[data-move="${other}"]`)]);
    setSlides(next);
  };
  const add = (files: File[]) => {
    const added = files.slice(0, max - slides.length).map((file) => {
      const id = crypto.randomUUID();
      image(id).pick(file);
      return { id };
    });
    setSlides([...slides, ...added]);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* relative: the hidden file inputs are absolute, and would otherwise widen the page from off-screen slides. */}
      <ol aria-label={item} className="relative m-0 flex list-none gap-3 overflow-x-auto p-1 empty:hidden">
        {slides.map((slide, i) => (
          <li key={slide.id} data-slide={slide.id} className="flex w-52 shrink-0 flex-col gap-3 rounded-lg border border-line bg-white p-3">
            <div className="flex items-center justify-between">
              <Button variant="bare" data-move="left" className={slideArrow} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`${item} ${i + 1}を左へ`}>
                ◀
              </Button>
              <span className="text-[13px] font-semibold tabular-nums">{i + 1}</span>
              <Button variant="bare" data-move="right" className={slideArrow} disabled={i === slides.length - 1} onClick={() => move(i, i + 1)} aria-label={`${item} ${i + 1}を右へ`}>
                ▶
              </Button>
            </div>
            <div className="self-center">
              <BlockImagePicker
                id={`${path}.slides.${i}.image`}
                label={`${item} ${i + 1}`}
                slot={image(slide.id)}
                present
                errors={errors[`${path}.slides.${i}.image`]}
                // Removing a slide's image removes the slide.
                onPresence={(present) => {
                  if (present) return;
                  focusAfterRender([`[data-row="${CSS.escape(block.id)}"] [data-first]`]);
                  setSlides(slides.filter((other) => other.id !== slide.id));
                }}
              />
            </div>
            <TextField
              name={`${path}.slides.${i}.url`}
              label="URL（任意）"
              type="url"
              placeholder="https://"
              value={slide.url ?? ""}
              onChange={(e) => setSlide(slide.id, { url: e.target.value })}
              errors={errors[`${path}.slides.${i}.url`]}
            />
            {slide.url ? (
              <OpenInBrowserField name={`${path}.slides.${i}.openInBrowser`} checked={slide.openInBrowser} onChange={(openInBrowser) => setSlide(slide.id, { openInBrowser })} />
            ) : null}
          </li>
        ))}
      </ol>
      {slides.length < max ? <AddImagesTile label={addLabel} hint={`${max} 枚まで`} onAdd={add} /> : null}
      <FieldError errors={errors[`${path}.slides`]} />
    </div>
  );
}

function MapFields({ block, path, errors, onChange }: BlockFieldsProps<"map">) {
  return (
    <>
      <TextField name={`${path}.query`} label="住所か店名" value={block.query} onChange={(e) => onChange({ query: e.target.value })} errors={errors[`${path}.query`]} />
      <TextField name={`${path}.label`} label="表示名（任意）" value={block.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} errors={errors[`${path}.label`]} />
    </>
  );
}

const FEED_COUNTS = Array.from({ length: MAX_FEED_ITEMS }, (_, i) => i + 1);

function FeedFields({ block, path, errors, onChange }: BlockFieldsProps<"feed">) {
  return (
    <>
      <TextField name={`${path}.url`} label="URL" type="url" placeholder="note やブログの URL" value={block.url} onChange={(e) => onChange({ url: e.target.value })} errors={errors[`${path}.url`]} />
      <SelectField name={`${path}.count`} label="記事の数" value={block.count} onChange={(e) => onChange({ count: Number(e.target.value) })} errors={errors[`${path}.count`]}>
        {FEED_COUNTS.map((count) => (
          <option key={count} value={count}>
            {count} 件
          </option>
        ))}
      </SelectField>
      <CheckField label="記事の画像を出す" name={`${path}.thumbnails`} checked={block.thumbnails ?? false} onChange={(e) => onChange({ thumbnails: e.target.checked || undefined })} />
    </>
  );
}

const newFaqItem = (): FaqItem => ({ id: crypto.randomUUID(), question: "", answer: "" });

function FaqFields({ block, path, errors, onChange }: BlockFieldsProps<"faq">) {
  const { items } = block;
  const focusAfterRender = useFocusAfterRender();
  const inItem = (id: string, inner: string) => `[data-faq-item="${CSS.escape(id)}"] ${inner}`;
  const setItems = (next: FaqItem[]) => onChange({ items: next });
  const setItem = (id: string, change: Partial<FaqItem>) => setItems(items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const move = (from: number, to: number) => {
    const next = items.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    const [same, other] = to < from ? ["up", "down"] : ["down", "up"];
    focusAfterRender([inItem(item!.id, `[data-move="${same}"]`), inItem(item!.id, `[data-move="${other}"]`)]);
    setItems(next);
  };
  const add = () => {
    const item = newFaqItem();
    focusAfterRender([inItem(item.id, "input")]);
    setItems([...items, item]);
  };
  const remove = (i: number) => {
    const neighbor = items[i + 1] ?? items[i - 1];
    focusAfterRender([neighbor ? inItem(neighbor.id, "input") : `[data-row="${CSS.escape(block.id)}"] [data-add="faq"]`]);
    setItems(items.filter((_, j) => j !== i));
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ol aria-label="質問" className="m-0 flex list-none flex-col gap-3 p-0 empty:hidden">
        {items.map((item, i) => (
          <li key={item.id} data-faq-item={item.id} className="flex flex-col gap-3 rounded-lg border border-line bg-white p-3">
            <div className="flex items-center gap-1">
              <span className="mr-auto text-[13px] font-semibold tabular-nums">質問 {i + 1}</span>
              <Button variant="bare" data-move="up" className={slideArrow} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`質問 ${i + 1}を上へ`}>
                ▲
              </Button>
              <Button variant="bare" data-move="down" className={slideArrow} disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`質問 ${i + 1}を下へ`}>
                ▼
              </Button>
              <IconButton icon={ICONS.trash} variant="danger" onClick={() => remove(i)} label={`質問 ${i + 1}を削除`} title="削除" />
            </div>
            <TextField name={`${path}.items.${i}.question`} label="質問" value={item.question} onChange={(e) => setItem(item.id, { question: e.target.value })} errors={errors[`${path}.items.${i}.question`]} />
            <TextArea name={`${path}.items.${i}.answer`} label="答え" value={item.answer} onChange={(e) => setItem(item.id, { answer: e.target.value })} errors={errors[`${path}.items.${i}.answer`]} />
          </li>
        ))}
      </ol>
      {items.length < MAX_FAQ_ITEMS ? (
        <Button data-add="faq" data-first className="self-start" onClick={add}>
          <Icon d={ICONS.plus} />
          質問を追加
        </Button>
      ) : null}
      <FieldError errors={errors[`${path}.items`]} />
    </div>
  );
}

const draftSlides = z.array(Slide.omit({ image: true }).extend({ url: z.string().optional() }));

// What every list of images has in common.
const slideList = {
  // A slide without a URL is not a link, so it has nothing to open anywhere.
  stored: <B extends { slides: DraftSlide[] }>(block: B): B => ({
    ...block,
    slides: block.slides.map(({ url, openInBrowser, ...slide }) => (url?.trim() ? { ...slide, url: url.trim(), openInBrowser } : slide)),
  }),
  images: (block: { slides: DraftSlide[] }) => block.slides.map((slide, i) => ({ id: slide.id, path: `slides.${i}.image`, required: true })),
  keyed: <B extends { slides: DraftSlide[] }>(block: B, keyOf: (id: string) => string | undefined) => ({
    ...block,
    slides: block.slides.flatMap((slide): Slide[] => {
      const key = keyOf(slide.id);
      return key === undefined ? [] : [{ ...slide, image: { key } }];
    }),
  }),
  drawable: (block: { slides: DraftSlide[] }) => block.slides.length > 0,
  summary: (block: { slides: DraftSlide[] }) => (block.slides.length ? `${block.slides.length} 枚` : ""),
  untitled: "（画像なし）",
  name: () => "",
  Fields: SlidesFields,
};

const linkDraft = LinkBlock.extend({ label: z.string(), url: z.string(), color: z.string().optional(), textColor: z.string().optional(), image: z.object({ layout: ImageLayout }).optional(), ...draftPeriod });

export const GROUP_ICON = "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5";

// Everything the editor knows about each kind of block. The add menu lists them in this order.
const BLOCKS: { [K in BlockKind]: BlockSpec<K> } = {
  link: {
    label: "リンク",
    icon: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
    rowIcon: (block) => block.icon && <LinkMark icon={block.icon} />,
    draft: linkDraft,
    empty: (id) => ({ kind: "link", id, label: "", url: "" }),
    stored: (block) => ({
      ...block,
      label: block.label.trim(),
      url: toLinkUrl(block.url),
      openInBrowser: opensInBrowser(block.url) ? block.openInBrowser : undefined,
    }),
    images: (block) => (block.image ? [{ id: block.id, path: "image" }] : []),
    keyed: ({ image, ...block }, keyOf) => {
      const key = keyOf(block.id);
      return image && key !== undefined ? { ...block, image: { ...image, key } } : block;
    },
    drawable: (block) => Boolean(block.label && block.url),
    summary: (block) => block.label,
    untitled: "（ラベル未入力）",
    name: (block) => block.label,
    subtitle: (block) => {
      const url = rowSubtitle(block.url, block.openInBrowser && opensInBrowser(block.url));
      if (!block.pinned) return url;
      return (
        <span className="flex items-center gap-1.5">
          <RowChip>固定</RowChip>
          <span className="truncate">{url}</span>
        </span>
      );
    },
    color: (block, theme) => block.color ?? theme.linkDefault,
    textColor: (block) => block.textColor,
    Fields: LinkFields,
  },
  group: {
    label: "グループ",
    icon: GROUP_ICON,
    draft: GroupBlock.extend({ title: z.string().optional(), links: z.array(linkDraft), ...draftPeriod }),
    empty: (id) => ({ kind: "group", id, layout: "list", links: [] }),
    stored: (block) => ({ ...block, title: block.title?.trim() || undefined, links: block.links.map(BLOCKS.link.stored) }),
    images: (block) => block.links.flatMap((link, i) => BLOCKS.link.images(link).map((image) => ({ ...image, path: `links.${i}.${image.path}` }))),
    keyed: (block, keyOf) => ({ ...block, links: block.links.map((link) => BLOCKS.link.keyed(link, keyOf)) }),
    drawable: (block) => block.links.some(BLOCKS.link.drawable),
    summary: (block) => block.title ?? "",
    untitled: "（題名なし）",
    name: (block) => block.title?.trim() ?? "",
    subtitle: (block) => `リンク ${block.links.length} 件`,
    Fields: GroupFields,
  },
  heading: {
    label: "見出し",
    icon: "M6 4.5v15M18 4.5v15M6 12h12",
    draft: HeadingBlock.extend({ text: z.string(), ...draftPeriod }),
    empty: (id) => ({ kind: "heading", id, text: "" }),
    stored: (block) => ({ ...block, text: block.text.trim() }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => block.text.trim() !== "",
    summary: (block) => block.text,
    untitled: "（見出し未入力）",
    name: (block) => block.text,
    Fields: HeadingFields,
  },
  text: {
    label: "テキスト",
    icon: "M4 6h16M4 12h16M4 18h10",
    draft: TextBlock.extend({ text: z.string(), ...draftPeriod }),
    empty: (id) => ({ kind: "text", id, text: "" }),
    // Leading spaces stay: a paragraph may be indented with them.
    stored: (block) => ({ ...block, text: block.text.trimEnd() }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => block.text.trim() !== "",
    summary: (block) => block.text,
    untitled: "（テキスト未入力）",
    // Too long to name a button with.
    name: () => "",
    Fields: TextFields,
  },
  embed: {
    label: "埋め込み",
    icon: "M3 5h18v14H3zM10 9l5 3-5 3z",
    rowIcon: (block) => {
      const embed = parseEmbed(block.url.trim());
      return embed && <Icon d={PROVIDER_ICONS[embed.provider]} />;
    },
    draft: EmbedBlock.extend({ url: z.string(), ...draftPeriod }),
    empty: (id) => ({ kind: "embed", id, url: "" }),
    stored: (block) => ({ ...block, url: block.url.trim() }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => parseEmbed(block.url.trim()) !== null,
    summary: (block) => parseEmbed(block.url.trim())?.name ?? (block.url.trim() ? "未対応の URL" : ""),
    untitled: "（URL 未入力）",
    // Two rows of one service would share a name.
    name: () => "",
    subtitle: (block) => block.url,
    Fields: EmbedFields,
  },
  slides: {
    label: "画像スライド",
    icon: "M7 5h10v14H7zM3 8v8M21 8v8",
    draft: SlidesBlock.extend({ slides: draftSlides, ...draftPeriod }),
    empty: (id) => ({ kind: "slides", id, slides: [] }),
    ...slideList,
  },
  gallery: {
    label: "写真ギャラリー",
    icon: "M4 4h7v16H4zM13 4h7v16h-7z",
    draft: GalleryBlock.extend({ slides: draftSlides, ...draftPeriod }),
    empty: (id) => ({ kind: "gallery", id, slides: [] }),
    ...slideList,
  },
  faq: {
    label: "よくある質問",
    icon: "M4 4.5h16v12h-8L7.5 20v-3.5H4zM9.8 8.8a2.2 2.2 0 1 1 3.2 2c-.7.4-1 .8-1 1.5M12 14.2v.1",
    draft: FaqBlock.extend({ items: z.array(FaqItem.extend({ question: z.string(), answer: z.string() })), ...draftPeriod }),
    empty: (id) => ({ kind: "faq", id, items: [newFaqItem()] }),
    stored: (block) => ({ ...block, items: block.items.map((item) => ({ ...item, question: item.question.trim(), answer: item.answer.trimEnd() })) }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => block.items.some(({ question }) => question.trim() !== ""),
    summary: (block) => block.items[0]?.question ?? "",
    untitled: "（質問未入力）",
    name: () => "",
    subtitle: (block) => `${block.items.length} 問`,
    Fields: FaqFields,
  },
  map: {
    label: "地図",
    icon: "M12 21c-4.5-4.8-6.5-8-6.5-11a6.5 6.5 0 0 1 13 0c0 3-2 6.2-6.5 11zM12 12.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 1 0 0 5",
    draft: MapBlock.extend({ query: z.string(), label: z.string().optional(), ...draftPeriod }),
    empty: (id) => ({ kind: "map", id, query: "" }),
    stored: (block) => ({ ...block, query: block.query.trim(), label: block.label?.trim() || undefined }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => block.query.trim() !== "",
    summary: (block) => block.label?.trim() || block.query,
    untitled: "（住所未入力）",
    name: (block) => block.label?.trim() || block.query,
    subtitle: (block) => (block.label?.trim() ? block.query : undefined),
    Fields: MapFields,
  },
  feed: {
    label: "新着記事",
    icon: "M5 5a14 14 0 0 1 14 14M5 11.5a7.5 7.5 0 0 1 7.5 7.5M6.2 17.8v.1",
    draft: FeedBlock.extend({ url: z.string(), count: z.number(), ...draftPeriod }),
    empty: (id) => ({ kind: "feed", id, url: "", count: 3, thumbnails: true }),
    stored: (block) => ({ ...block, url: block.url.trim() }),
    images: () => [],
    keyed: (block) => block,
    drawable: (block) => isWebUrl(block.url.trim()),
    summary: (block) => block.url.trim().replace(/^https?:\/\//i, ""),
    untitled: "（URL 未入力）",
    name: () => "",
    subtitle: (block) => `${block.count} 件`,
    Fields: FeedFields,
  },
};

// BLOCKS[block.kind] is correlated with the block by construction; TypeScript cannot follow that.
const specOf = (kind: BlockKind) => BLOCKS[kind] as unknown as BlockSpec<BlockKind>;

export const DraftBlock = z.union(Object.values(BLOCKS).map((spec) => spec.draft));

export const storedBlock = (block: EditorBlock): EditorBlock => specOf(block.kind).stored(block);
export const blockUploads = (block: EditorBlock) => specOf(block.kind).images(block);
export const keyedBlock = (block: EditorBlock, keyOf: (id: string) => string | undefined): Block => specOf(block.kind).keyed(block, keyOf);
const isDrawable = (block: EditorBlock): boolean => specOf(block.kind).drawable(block);
// What the preview can show: a link just added has no label or URL yet.
export const drawableBlocks = (blocks: EditorBlock[]): EditorBlock[] =>
  blocks.filter(isDrawable).map((block) => (block.kind === "group" ? { ...block, links: block.links.filter(isDrawable) } : block));
// Every link with the colors of this one, or nothing when they all have them.
export function withSharedColors(blocks: EditorBlock[], { color, textColor }: EditorBlockOf<"link">): EditorBlock[] | undefined {
  if (linksOf(blocks).every((link) => link.color === color && link.textColor === textColor)) return undefined;
  return mapLinks(blocks, { link: (link) => ({ ...link, color, textColor }) });
}
// The stored block as the editor takes it: the draft schema drops the image keys.
export const editorBlock = (block: Block): EditorBlock => DraftBlock.parse(block);

// The kind of a row, filled with the block's color when it has one, with a dot of a chosen text color.
// A block with an image shows that instead.
function BlockMark({ spec, icon = <Icon d={spec.icon} />, color, textColor, image }: { spec: BlockSpec<BlockKind>; icon?: ReactNode; color?: string; textColor?: string; image?: string }) {
  const label = [spec.label, color && `色 ${color}`, textColor && `文字の色 ${textColor}`].filter(Boolean).join(" ");
  if (image) return <img src={image} alt={label} title={label} width={32} height={32} className="size-8 shrink-0 rounded-lg border border-black/15 object-cover" />;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={color ? { background: color, color: readableOn(color) } : undefined}
      className={`relative flex size-8 shrink-0 items-center justify-center rounded-lg border border-black/15 ${color ? "" : "bg-fill"}`}
    >
      {icon}
      {textColor ? <span style={{ background: textColor }} className="absolute -right-1 -bottom-1 size-3 rounded-full border border-black/25 ring-2 ring-white" /> : null}
    </span>
  );
}

// What the row's buttons call a block. `number` is its place, for one without a name.
export const blockName = (block: EditorBlock, number: string) => specOf(block.kind).name(block) || `${specOf(block.kind).label} ${number}`;

export function BlockRow({
  block,
  path,
  number,
  expanded,
  errors,
  theme,
  clock,
  linkLook,
  image,
  onChange,
  shareColors,
  moves,
  onUp,
  onDown,
  onToggle,
  removal,
}: {
  block: EditorBlock;
  path: string;
  number: string;
  expanded: boolean;
  errors: FieldErrors;
  theme: ThemeDefinition;
  clock: StudioClock;
  linkLook: (color: string | undefined) => LinkLook;
  image: (id: string) => ImageSlot;
  onChange: (block: EditorBlock) => void;
  shareColors?: () => void;
  moves?: AddMenuItem[];
  onUp?: () => void;
  onDown?: () => void;
  onToggle: () => void;
  removal: Removal;
}) {
  const spec = specOf(block.kind);
  const name = blockName(block, number);
  // The row is marked with the first image it holds. The links of a group have rows of their own.
  const [first] = block.kind === "group" ? [] : spec.images(block);
  const slot = first ? image(first.id) : undefined;
  const mark = slot?.picked?.url ?? (slot?.stored ? mediaPath(slot.stored.key) : undefined);
  const schedule = (menu?: ScheduleMenu) => (
    <ScheduleFields
      period={block}
      path={path}
      name={name}
      errors={errors}
      clock={clock}
      onChange={(change) => onChange({ ...block, ...change })}
    >
      {menu}
    </ScheduleFields>
  );
  return (
    <ListRow
      id={block.id}
      name={name}
      leading={<BlockMark spec={spec} icon={spec.rowIcon?.(block) ?? undefined} color={spec.color?.(block, theme)} textColor={spec.textColor?.(block)} image={mark} />}
      title={spec.summary(block) || spec.untitled}
      subtitle={scheduleSubtitle(block, clock.now, spec.subtitle?.(block))}
      expanded={expanded}
      onUp={onUp}
      onDown={onDown}
      onToggle={onToggle}
      removal={removal}
    >
      <spec.Fields
        block={block}
        path={path}
        name={name}
        errors={errors}
        theme={theme}
        linkLook={linkLook}
        image={image}
        onChange={(change) => onChange({ ...block, ...change } as EditorBlock)}
        shareColors={shareColors}
        schedule={schedule}
        moves={moves}
      />
      {block.kind === "link" ? null : schedule()}
    </ListRow>
  );
}

/** `first` is the button that stands in place of an empty list. */
export function AddBlockMenu({ first, onAdd }: { first?: boolean; onAdd: (block: EditorBlock) => void }) {
  const items = (Object.keys(BLOCKS) as BlockKind[]).map((kind) => {
    const { label, icon, empty } = specOf(kind);
    return { id: kind, label, icon, onSelect: () => onAdd(empty(crypto.randomUUID())) };
  });
  if (first) return <AddMenu items={items} align="center" trigger={(props) => <Button data-add="blocks" {...props}><Icon d={ICONS.plus} />コンテンツを追加</Button>} />;
  return <AddMenu items={items} align="end" trigger={(props) => <IconButton icon={ICONS.plus} data-add="blocks" label="コンテンツを追加" title="追加" {...props} />} />;
}
