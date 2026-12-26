import { useEffect, useRef, useState } from "react";
import type { BlockOf } from "../../src/domain/section";
import { BlockImg } from "./block-img";

// The slides of a block, swiped sideways. The scrolling and snapping are the browser's own; the script
// adds the dots, which show the position and give a mouse something to move the slides with.
export function SlideCarousel({ block, className }: { block: BlockOf<"slides">; className: string }) {
  const track = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);
  // Until the script runs, the track keeps its scrollbar and the dots, which could not move it, stay hidden.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const { slides } = block;
  if (slides.length === 0) return null;
  const shown = Math.min(current, slides.length - 1);
  return (
    <div className={`sk-slides ${className}`} data-ready={ready || undefined}>
      <ul
        ref={track}
        className="sk-slides-track"
        onScroll={({ currentTarget: el }) => {
          // The last slides cannot reach the left edge, so the position is read as a share of the whole way.
          const end = el.scrollWidth - el.clientWidth;
          setCurrent(end > 0 ? Math.round((el.scrollLeft / end) * (slides.length - 1)) : 0);
        }}
      >
        {slides.map((slide, i) => {
          const image = <BlockImg id={slide.id} image={slide.image} alt={`スライド ${i + 1}`} eager={i === 0} />;
          return (
            <li key={slide.id}>
              {slide.url ? (
                <a className="sk-slide" href={slide.url} rel="noopener noreferrer" data-stat={`link:${slide.id}`}>
                  {image}
                </a>
              ) : (
                <div className="sk-slide">{image}</div>
              )}
            </li>
          );
        })}
      </ul>
      {slides.length > 1 ? (
        <div className="sk-slides-dots">
          {slides.map((slide, i) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`スライド ${i + 1} を表示`}
              aria-current={i === shown || undefined}
              onClick={() => track.current!.children[i]!.scrollIntoView({ block: "nearest", inline: "start" })}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
