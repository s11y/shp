import type { Section } from "../../src/domain/section";
import type { ThemeChoice } from "../../src/domain/theme";
import { ThemedPage, type PageBackground } from "../themes/themed-page";

// Renders through the same theme as the public page.
export function PreviewFrame({
  theme,
  sections,
  avatarSrc,
  background,
}: {
  theme: ThemeChoice;
  sections: Section[];
  avatarSrc?: string | null;
  background?: PageBackground | null;
}) {
  return (
    <section aria-label="プレビュー" className="lg:sticky lg:top-4">
      <h2 className="mb-2.5 text-xs font-semibold tracking-[0.06em] text-[#666666]">プレビュー</h2>
      <div className="h-150 overflow-auto rounded-[36px] border-8 border-[#111111]">
        <ThemedPage theme={theme} sections={sections} avatarSrc={avatarSrc} background={background} embedded />
      </div>
    </section>
  );
}
