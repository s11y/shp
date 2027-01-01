import { Button } from "@shp/ui";
import type { ReactNode } from "react";

// The top of the editor: its tabs, whether something is unsaved, and the button that saves it.
// Render it inside the editor's form.
export function PageHeader({ children, dirty, saving, disabled }: { children: ReactNode; dirty: boolean; saving: boolean; disabled: boolean }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      {children}
      <div className="flex items-center gap-3">
        <div aria-live="polite" className="text-[13px] text-muted">
          {/* Short on a phone, where the full line would wrap and push the editor down at the first keystroke. */}
          {dirty && !saving ? (
            <span>
              未保存<span className="max-sm:sr-only">の変更があります</span>
            </span>
          ) : null}
        </div>
        <Button type="submit" variant="primary" disabled={saving || disabled || !dirty}>
          {saving ? "保存しています…" : "保存する"}
        </Button>
      </div>
    </header>
  );
}
