import type { ReactNode } from "react";
import type { Slide } from "../../src/domain/section";

// The frame of one slide or gallery photo, which is a link when it has a URL.
export function SlideLink({ slide, children }: { slide: Slide; children: ReactNode }) {
  if (!slide.url) return <div className="sk-slide">{children}</div>;
  return (
    <a className="sk-slide" href={slide.url} rel="noopener noreferrer" data-stat={`link:${slide.id}`}>
      {children}
    </a>
  );
}
