import { useRef, useState } from "react";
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

type Action = { kind: "remove" | "undo"; onClick: () => void };

const ACTION_LABEL = { remove: "削除", undo: "元に戻す" } as const;

const imageItem = (items: DataTransferItemList) => Array.from(items).find((item) => item.kind === "file" && ACCEPT.includes(item.type));

// Accepts a dropped image on the element these handlers are spread onto.
function useDrop(onDrop: (file: File) => void) {
  const [over, setOver] = useState(false);
  const handlers = {
    onDragOver: (e: React.DragEvent) => {
      if (!imageItem(e.dataTransfer.items)) return;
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
      const file = imageItem(e.dataTransfer.items)?.getAsFile();
      if (file) onDrop(file);
    },
  };
  return { over, handlers };
}

// The preview opens a dialog to choose, drop, remove, or restore the image. An image dropped on the preview
// itself is taken too.
export function ImagePicker({
  name,
  label,
  shape,
  filled,
  preview,
  action,
  errors,
  inputRef,
  onPick,
}: {
  name: string;
  label: string;
  shape: "circle" | "square";
  filled: boolean;
  preview: React.ReactNode;
  action?: Action;
  errors: string[] | undefined;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (file: File | undefined) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  const take = (file: File) => {
    close();
    onPick(file);
  };
  const thumb = useDrop(take);
  const area = useDrop(take);
  const round = shape === "circle" ? "rounded-full" : "rounded-lg";
  const dashed = "outline-2 outline-offset-2 outline-dashed outline-[#111111]";
  return (
    <div className="flex flex-col items-start gap-1.5">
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
      <input
        id={name}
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
        <p id={`${name}-error`} className={`m-0 ${errorText}`}>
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
