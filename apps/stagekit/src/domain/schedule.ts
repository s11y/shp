import type { Block, Section } from "./section";

type Period = Pick<Block, "showFrom" | "showUntil">;
export type BlockState = "upcoming" | "shown" | "ended";

const MINUTE_MS = 60_000;

// The wall-clock time there, in the form of showFrom and showUntil, so that the strings compare.
export function wallClock(ms: number, timeZone: string): string {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    // Midnight is 00:00, not 24:00.
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

// From the minute of showFrom up to, not including, the minute of showUntil.
export function blockState({ showFrom, showUntil }: Period, now: string): BlockState {
  if (showUntil && now >= showUntil) return "ended";
  return showFrom && now < showFrom ? "upcoming" : "shown";
}

const shownNow = <B extends Period>(blocks: B[], now: string) =>
  blocks.filter((block) => blockState(block, now) === "shown").map(({ showFrom, showUntil, ...block }) => block as B);

// What a visitor gets at `now`: the blocks then shown, without their periods. A group goes with its last link.
export function shownSections(sections: Section[], now: string): Section[] {
  return sections.map((section) =>
    section.type === "blocks"
      ? {
          ...section,
          blocks: shownNow(section.blocks, now).flatMap((block): Block[] => {
            if (block.kind !== "group") return [block];
            const links = shownNow(block.links, now);
            return links.length > 0 ? [{ ...block, links }] : [];
          }),
        }
      : section,
  );
}

// Whole seconds from `ms` until a block changes state, at most `max`. Asks what the clock there reads at
// each coming minute instead of converting showFrom back to an instant, which daylight saving makes ambiguous.
export function secondsUntilChange(sections: Section[], ms: number, timeZone: string, max: number): number {
  const blocks = sections.flatMap((section) => (section.type === "blocks" ? section.blocks.flatMap((block): Block[] => (block.kind === "group" ? [block, ...block.links] : [block])) : []));
  const statesAt = (at: number) => {
    const now = wallClock(at, timeZone);
    return blocks.map((block) => blockState(block, now)).join();
  };
  const current = statesAt(ms);
  for (let at = (Math.floor(ms / MINUTE_MS) + 1) * MINUTE_MS; at - ms < max * 1000; at += MINUTE_MS) {
    if (statesAt(at) !== current) return Math.floor((at - ms) / 1000);
  }
  return max;
}

// "日本標準時"
export function timeZoneName(timeZone: string): string {
  const format = new Intl.DateTimeFormat("ja-JP", { timeZone, timeZoneName: "longGeneric" });
  return format.formatToParts().find((p) => p.type === "timeZoneName")!.value;
}
