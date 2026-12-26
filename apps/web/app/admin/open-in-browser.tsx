// Unchecked is stored as absent.
export function OpenInBrowserField({ name, checked, onChange }: { name: string; checked?: boolean; onChange: (checked: true | undefined) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold">
      <input
        type="checkbox"
        name={name}
        checked={checked ?? false}
        onChange={(e) => onChange(e.target.checked || undefined)}
        className="size-4 shrink-0 accent-[#111111]"
      />
      外部ブラウザで開く
    </label>
  );
}

// The collapsed row names the setting, so it can be checked without opening every row.
export function rowSubtitle(url: string, openInBrowser?: boolean) {
  if (!openInBrowser) return url;
  return (
    <span className="flex items-center gap-1.5">
      <span className="shrink-0 rounded border border-[#d4d4d4] px-1 text-[11px] text-[#555555]">外部で開く</span>
      <span className="truncate">{url}</span>
    </span>
  );
}
