import { useEffect, useRef, useState } from "react";
import type { BlockOf } from "../../src/domain/section";

async function copy(source: HTMLElement) {
  try {
    await navigator.clipboard.writeText(source.textContent);
  } catch {
    // Some in-app browsers refuse the clipboard API. The text stays selected, so it can be copied by hand too.
    getSelection()?.selectAllChildren(source);
    return document.execCommand("copy");
  }
  return true;
}

export function TextBlockView({ block, className }: { block: BlockOf<"text">; className: string }) {
  const source = useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!block.copyable) return <p className={className}>{block.text}</p>;
  return (
    <div className={`sk-copyable ${className}`}>
      <p ref={source}>{block.text}</p>
      <button type="button" onClick={async () => setCopied(await copy(source.current!))}>
        <span aria-live="polite">{copied ? "コピーしました" : "コピーする"}</span>
      </button>
    </div>
  );
}
