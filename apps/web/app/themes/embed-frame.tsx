import { parseEmbed } from "../../src/domain/embed";

// The player of an embed block: a row as wide as the other blocks, around a box the size of the player.
// A URL with no player draws nothing.
export function EmbedFrame({ url, className }: { url: string; className: string }) {
  const embed = parseEmbed(url);
  if (!embed) return null;
  return (
    <div className={className}>
      <div className="sk-embed-box" style={"maxWidth" in embed.size ? { maxWidth: embed.size.maxWidth } : undefined}>
        <iframe src={embed.src} title={embed.name} style={embed.size} allow={embed.allow} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />
      </div>
    </div>
  );
}
