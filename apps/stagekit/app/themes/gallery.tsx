import type { BlockOf } from "../../src/domain/section";
import { BlockImg } from "./block-img";
import { SlideLink } from "./slide-link";

// Upright photos in two columns. `className` is the theme's for slides, whose frame they share.
export function Gallery({ block, className }: { block: BlockOf<"gallery">; className: string }) {
  if (block.slides.length === 0) return null;
  return (
    <div className={`sk-gallery ${className}`}>
      <ul>
        {block.slides.map((slide, i) => (
          <li key={slide.id}>
            <SlideLink slide={slide}>
              <BlockImg id={slide.id} image={slide.image} shape="photo" alt={`写真 ${i + 1}`} />
            </SlideLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
