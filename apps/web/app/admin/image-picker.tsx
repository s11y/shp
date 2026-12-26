import { useEffect, useRef, useState } from "react";
import type { StoredImage } from "../../src/domain/section";
import { mediaPath } from "../storefront/media";
import { deleteButton, Icon, iconButton, PENCIL, PLUS, TRASH } from "./list-row";
import { errorText, focusRing, secondaryButton } from "./ui";

const ACCEPT = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export type PickedImage = { file: File; url: string };

// Holds the file picked for upload. The file input gets the resized file, so the form posts that one.
export function useImagePick(resize: (file: File) => Promise<File>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [resizing, setResizing] = useState(false);

  const replace = (next: PickedImage | null) =>
    setPicked((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return next;
    });

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return replace(null);
    setResizing(true);
    const file = await resize(chosen);
    setResizing(false);
    const input = inputRef.current;
    if (input && input.files?.[0] !== file) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
    }
    replace({ file, url: URL.createObjectURL(file) });
  };

  const clear = () => {
    replace(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  return { inputRef, picked, resizing, pick, clear };
}

// Files picked for upload, by the id of what each is for. <ImageUploads> posts them.
export function useImagePicks(resize: (file: File) => Promise<File>) {
  const [picked, setPicked] = useState<Record<string, PickedImage>>({});
  const [resizing, setResizing] = useState(0);
  // A pick that another pick or a removal of the same id overtook is dropped.
  const turns = useRef(new Map<string, number>());
  const takeTurn = (id: string) => {
    const turn = (turns.current.get(id) ?? 0) + 1;
    turns.current.set(id, turn);
    return turn;
  };

  const put = (id: string, next: PickedImage | null) =>
    setPicked((current) => {
      const { [id]: previous, ...rest } = current;
      if (previous) URL.revokeObjectURL(previous.url);
      return next ? { ...rest, [id]: next } : rest;
    });

  const pick = async (id: string, chosen: File) => {
    const turn = takeTurn(id);
    setResizing((n) => n + 1);
    const file = await resize(chosen);
    setResizing((n) => n - 1);
    if (turns.current.get(id) === turn) put(id, { file, url: URL.createObjectURL(file) });
  };

  const unpick = (id: string) => {
    takeTurn(id);
    put(id, null);
  };

  const latest = useRef(picked);
  latest.current = picked;
  useEffect(() => () => Object.values(latest.current).forEach(({ url }) => URL.revokeObjectURL(url)), []);

  return { picked, resizing: resizing > 0, pick, unpick };
}

function fill(input: HTMLInputElement | null, file: File) {
  if (!input) return;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
}

// The inputs that post the picked files. They stay mounted while rows open and close.
export function ImageUploads({ picked, field }: { picked: Record<string, PickedImage>; field: (id: string) => string }) {
  return Object.entries(picked).map(([id, { file }]) => <input key={id} type="file" name={field(id)} hidden ref={(input) => fill(input, file)} />);
}

// What the editor knows about the image of one id, and how to change the pick.
export type ImageSlot = {
  picked?: PickedImage;
  stored?: StoredImage;
  pick: (file: File) => void;
  unpick: () => void;
};

// The image of anything a block holds. `present` is what the form posts: false removes the stored file.
export function BlockImagePicker({
  id,
  label,
  slot,
  present,
  errors,
  onPresence,
  beside,
}: {
  id: string;
  label: string;
  slot: ImageSlot;
  present: boolean;
  errors: string[] | undefined;
  onPresence: (present: boolean) => void;
  beside?: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { picked, stored } = slot;
  const src = picked?.url ?? (present && stored ? mediaPath(stored.key) : undefined);
  return (
    <ImagePicker
      id={id}
      label={label}
      shape="square"
      filled={Boolean(src)}
      preview={
        src ? (
          <img src={src} alt="" width={96} height={96} className="block size-24 object-cover" />
        ) : (
          <span className="flex size-24 items-center justify-center bg-[#eeeeee] text-[#888888]">
            <Icon d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01" />
          </span>
        )
      }
      action={
        picked
          ? {
              kind: "remove",
              // Back to the stored image, if there is one.
              onClick: () => {
                slot.unpick();
                if (!stored) onPresence(false);
              },
            }
          : stored
            ? {
                kind: present ? "remove" : "undo",
                onClick: () => {
                  // Also drops a replacement that is still being resized.
                  slot.unpick();
                  onPresence(!present);
                },
              }
            : undefined
      }
      errors={errors}
      inputRef={inputRef}
      beside={beside}
      onPick={(file) => {
        if (!file) return;
        onPresence(true);
        slot.pick(file);
        // So that picking the same file again is still a change.
        if (inputRef.current) inputRef.current.value = "";
      }}
    />
  );
}

type Action = { kind: "remove" | "undo"; onClick: () => void };

const ACTION_LABEL = { remove: "削除", undo: "元に戻す" } as const;

const imageItems = (items: DataTransferItemList) => Array.from(items).filter((item) => item.kind === "file" && ACCEPT.includes(item.type));

// Accepts dropped images on the element these handlers are spread onto.
function useDrop(onDrop: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const handlers = {
    onDragOver: (e: React.DragEvent) => {
      if (imageItems(e.dataTransfer.items).length === 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(false);
      const files = imageItems(e.dataTransfer.items).flatMap((item) => item.getAsFile() ?? []);
      if (files.length > 0) onDrop(files);
    },
  };
  return { over, handlers };
}

// The preview opens a dialog to choose, drop, remove, or restore the image. An image dropped on the preview
// itself is taken too.
export function ImagePicker({
  id,
  name,
  label,
  shape,
  filled,
  preview,
  action,
  errors,
  inputRef,
  onPick,
  beside,
}: {
  id: string;
  // Set when this input itself posts the file.
  name?: string;
  label: string;
  shape: "circle" | "square";
  filled: boolean;
  preview: React.ReactNode;
  action?: Action;
  errors: string[] | undefined;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (file: File | undefined) => void;
  // Controls shown next to the thumbnail.
  beside?: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  // One place for one image: of several dropped files the first is taken.
  const take = ([file]: File[]) => {
    close();
    onPick(file);
  };
  const thumb = useDrop(take);
  const area = useDrop(take);
  const round = shape === "circle" ? "rounded-full" : "rounded-lg";
  const dashed = "outline-2 outline-offset-2 outline-dashed outline-[#111111]";
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-label={`${label}を編集`}
          aria-haspopup="dialog"
          title="編集"
          onClick={() => dialog.current?.showModal()}
          {...thumb.handlers}
          className={`group relative block size-24 cursor-pointer overflow-hidden ${round} ${focusRing} ${thumb.over ? dashed : ""}`}
        >
          {preview}
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity ${thumb.over ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}
          >
            <Icon d={filled ? PENCIL : PLUS} />
          </span>
        </button>
        {beside}
      </div>
      <input
        id={id}
        ref={inputRef}
        name={name}
        type="file"
        accept={ACCEPT.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        aria-invalid={errors ? true : undefined}
        onChange={(e) => {
          close();
          onPick(e.target.files?.[0]);
        }}
        className="sr-only"
      />
      {errors ? (
        <p id={`${id}-error`} className={`m-0 ${errorText}`}>
          {errors.join(" ")}
        </p>
      ) : null}
      <dialog
        ref={dialog}
        aria-label={label}
        onClick={(e) => e.target === e.currentTarget && close()}
        {...area.handlers}
        className="m-auto w-[min(420px,calc(100vw-32px))] rounded-xl border border-[#e5e5e5] bg-white p-0 text-[#111111] shadow-xl backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-base font-bold">{label}</h2>
            <button type="button" aria-label="閉じる" title="閉じる" onClick={close} className={`${iconButton} border-0 text-[#333333]`}>
              <Icon d="M7 7l10 10M17 7L7 17" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={`flex min-h-44 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed text-sm text-[#555555] ${area.over ? "border-[#111111] bg-[#f5f5f5]" : "border-[#d4d4d4] hover:bg-[#fafafa]"} ${focusRing}`}
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-[#f0f0f0] text-[#333333]">
              <Icon d="M12 16V4M7 9l5-5 5 5M5 20h14" />
            </span>
            <span>
              画像をドロップ、または<span className="font-semibold text-[#111111] underline">選ぶ</span>
            </span>
          </button>
          {action ? (
            <button
              type="button"
              aria-label={`${label}を${ACTION_LABEL[action.kind]}`}
              title={ACTION_LABEL[action.kind]}
              onClick={() => {
                action.onClick();
                close();
              }}
              className={`self-start ${action.kind === "remove" ? deleteButton : secondaryButton}`}
            >
              {action.kind === "remove" ? <Icon d={TRASH} /> : ACTION_LABEL[action.kind]}
            </button>
          ) : null}
        </div>
      </dialog>
    </div>
  );
}

// Adds images, one or several at once, from the file chooser or a drop.
export function AddImagesTile({ label, hint, onAdd }: { label: string; hint: string; onAdd: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const drop = useDrop(onAdd);
  return (
    <>
      <button
        type="button"
        data-first
        aria-label={label}
        title={label}
        onClick={() => inputRef.current?.click()}
        {...drop.handlers}
        className={`flex min-h-20 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed text-[#555555] ${drop.over ? "border-[#111111] bg-[#f0f0f0]" : "border-[#d4d4d4] bg-white hover:bg-[#f5f5f5]"} ${focusRing}`}
      >
        <Icon d={PLUS} />
        <span className="text-[11px]">{hint}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // So that picking the same files again is still a change.
          e.target.value = "";
          if (files.length > 0) onAdd(files);
        }}
        className="sr-only"
      />
    </>
  );
}
