import { useEffect, useRef, useState } from "react";
import { measuredHeight, parseEmbed, type Embed } from "../../src/domain/embed";
import { useSettled } from "./use-settled";

const frameProps = { loading: "lazy", referrerPolicy: "strict-origin-when-cross-origin" } as const;

// A player as tall as it says it is. It says so once, when it loads, so the iframe waits until someone listens.
function MeasuredFrame({ src, title, allow, untilMeasured }: { src: string; title: string; allow: string; untilMeasured: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [listening, setListening] = useState(false);
  const [height, setHeight] = useState(untilMeasured);
  useEffect(() => {
    const onMessage = ({ source, origin, data }: MessageEvent) => {
      if (!source || source !== frame.current?.contentWindow || origin !== new URL(src).origin) return;
      const measured = measuredHeight(data);
      if (measured !== null) setHeight(measured);
    };
    window.addEventListener("message", onMessage);
    setListening(true);
    return () => window.removeEventListener("message", onMessage);
  }, [src]);
  return (
    <div className="sk-embed-measured" style={{ height }}>
      {listening ? <iframe {...frameProps} ref={frame} src={src} title={title} allow={allow} /> : null}
    </div>
  );
}

function SettledFrame({ embed: { src, name, allow }, untilMeasured }: { embed: Embed; untilMeasured: number }) {
  const settled = useSettled(src);
  return <MeasuredFrame key={settled} src={settled} title={name} allow={allow} untilMeasured={untilMeasured} />;
}

// The player of an embed block: a row as wide as the other blocks, around a box the size of the player.
// A URL with no player draws nothing.
export function EmbedFrame({ url, className }: { url: string; className: string }) {
  const embed = parseEmbed(url);
  if (!embed) return null;
  const { size } = embed;
  return (
    <div className={className}>
      <div className="sk-embed-box" style={"maxWidth" in size ? { maxWidth: size.maxWidth } : undefined}>
        {"untilMeasured" in size ? (
          <SettledFrame embed={embed} untilMeasured={size.untilMeasured} />
        ) : (
          <iframe {...frameProps} src={embed.src} title={embed.name} style={size} allow={embed.allow} />
        )}
      </div>
    </div>
  );
}
