import type { ReactNode } from "react";
import type { FeedArticle } from "../../src/domain/feed";
import type { Section } from "../../src/domain/section";
import type { ThemeChoice } from "../../src/domain/theme";
import { PickedImageSrcs } from "../themes/block-img";
import { FeedArticles } from "../themes/feed";
import { ThemedPage, type PageBackground } from "../themes/themed-page";

// Renders through the same theme as the public page.
export function PreviewFrame({
  theme,
  sections,
  avatarSrc,
  background,
  imageSrcs = {},
  feeds = {},
}: {
  theme: ThemeChoice;
  sections: Section[];
  avatarSrc?: string | null;
  background?: PageBackground | null;
  // Picked files that have no key yet, by the id of what each is for.
  imageSrcs?: Readonly<Record<string, string>>;
  feeds?: Readonly<Record<string, FeedArticle[]>>;
}) {
  return (
    <section aria-label="プレビュー">
      <h2 className="mb-2.5 text-xs max-lg:sr-only font-semibold tracking-[0.06em] text-muted">プレビュー</h2>
      <div className="overflow-auto border-ink max-lg:mx-auto max-lg:h-[34svh] max-lg:w-65 max-lg:rounded-3xl max-lg:border-6 lg:h-150 lg:rounded-[36px] lg:border-8">
        {/* On a small screen, a phone-wide page scaled down to the frame. */}
        <div className="h-full max-lg:[zoom:0.65]">
          <PickedImageSrcs value={imageSrcs}>
            <FeedArticles value={feeds}>
              <ThemedPage theme={theme} sections={sections} avatarSrc={avatarSrc} background={background} embedded />
            </FeedArticles>
          </PickedImageSrcs>
        </div>
      </div>
    </section>
  );
}

// An edit screen's body. The preview stays in sight while the fields scroll: beside them, or above them
// on a small screen.
export function WithPreview({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="beside-preview min-w-0">{children}</div>
      <div className="pinned-preview sticky top-0 min-w-0 max-lg:z-5 max-lg:order-first max-lg:-mx-4 max-lg:bg-ground max-lg:py-2 lg:top-4">{preview}</div>
    </div>
  );
}
