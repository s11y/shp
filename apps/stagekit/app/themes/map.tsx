import { directionsUrl, mapEmbedUrl } from "../../src/domain/map";
import type { BlockOf } from "../../src/domain/section";
import { useSettled } from "./use-settled";

// A map over the name of the place and the way there. The name and the link stay when Google shows no map.
export function MapView({ block, className }: { block: BlockOf<"map">; className: string }) {
  const { id, query, label } = block;
  const src = mapEmbedUrl(useSettled(query));
  return (
    <div className={`sk-map ${className}`}>
      {/* React sets these in order, and a browser starts on the src at once unless it is already lazy. */}
      {/* The key makes a new iframe for a new place: a changed src would add to the history of the admin. */}
      <iframe key={src} loading="lazy" src={src} title={`${label ?? query}の地図`} allow="fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
      <div className="sk-map-place">
        <p>
          <strong>{label ?? query}</strong>
          {label ? <span>{query}</span> : null}
        </p>
        <a href={directionsUrl(query)} rel="noopener noreferrer" data-stat={`link:${id}`}>
          経路を見る
        </a>
      </div>
    </div>
  );
}
