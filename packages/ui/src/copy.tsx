import { useState } from "react";
import { Button, IconButton, ICONS } from "./index.tsx";

type CopySource = { text: string } | { path: string } | { png: () => Promise<Blob> };

function write(source: CopySource) {
  // Safari allows a copy only during the click, so the image goes in as a promise and is not awaited first.
  if ("png" in source) return navigator.clipboard.write([new ClipboardItem({ "image/png": source.png() })]);
  return navigator.clipboard.writeText("text" in source ? source.text : new URL(source.path, location.href).href);
}

/** Copies `text`, the full URL of `path`, or the image `png` makes. */
export function useCopy(source: CopySource) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await write(source);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return { state, copy, result: { idle: null, done: "コピーしました", failed: "コピーできませんでした" }[state] };
}

export function CopyButton({ label, ...source }: { label: string } & CopySource) {
  const { copy, result } = useCopy(source);
  return (
    <Button onClick={copy}>
      <span aria-live="polite">{result ?? label}</span>
    </Button>
  );
}

/** For a list, where `label` also names the row. */
export function CopyIconButton({ label, title, ...source }: { label: string; title: string } & CopySource) {
  const { state, copy, result } = useCopy(source);
  return (
    <>
      <IconButton icon={{ idle: ICONS.copy, done: ICONS.check, failed: ICONS.alert }[state]} label={label} title={result ?? title} onClick={copy} />
      <span role="status" className="ui-sr-only">{result}</span>
    </>
  );
}
