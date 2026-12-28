import { CheckField } from "@shp/ui";

// Unchecked is stored as absent.
export function OpenInBrowserField({ name, checked, onChange }: { name: string; checked?: boolean; onChange: (checked: true | undefined) => void }) {
  return <CheckField label="外部ブラウザで開く" name={name} checked={checked ?? false} onChange={(e) => onChange(e.target.checked || undefined)} />;
}

// The collapsed row names the setting, so it can be checked without opening every row.
export function rowSubtitle(url: string, openInBrowser?: boolean) {
  if (!openInBrowser) return url;
  return (
    <span className="flex items-center gap-1.5">
      <span className="shrink-0 rounded border border-edge px-1 text-[11px] text-soft">外部で開く</span>
      <span className="truncate">{url}</span>
    </span>
  );
}
