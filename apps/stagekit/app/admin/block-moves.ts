import { withoutBlock } from "../../src/domain/section";
import type { EditorBlock, EditorBlockOf } from "./blocks";

type Group = EditorBlockOf<"group">;
type Link = EditorBlockOf<"link">;

// The blocks and the links of their groups, in the order of their rows.
export const allRows = (blocks: EditorBlock[]): EditorBlock[] => blocks.flatMap((block): EditorBlock[] => (block.kind === "group" ? [block, ...block.links] : [block]));

export const groupOf = (blocks: EditorBlock[], id: string): Group | undefined =>
  blocks.find((block): block is Group => block.kind === "group" && block.links.some((link) => link.id === id));

export const replaceBlock = (blocks: EditorBlock[], next: EditorBlock): EditorBlock[] =>
  blocks.map((block) => {
    if (block.id === next.id) return next;
    return block.kind === "group" ? { ...block, links: block.links.map((link) => (link.id === next.id ? (next as Link) : link)) } : block;
  });

export function swapped<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function moveIntoGroup(blocks: EditorBlock[], id: string, groupId: string, at: "first" | "last" = "last"): EditorBlock[] {
  const link = allRows(blocks).find((block) => block.id === id) as Link;
  return withoutBlock(blocks, id).map((block) =>
    block.kind === "group" && block.id === groupId ? { ...block, links: at === "first" ? [link, ...block.links] : [...block.links, link] } : block,
  );
}

export function moveOutOfGroup(blocks: EditorBlock[], id: string, side: "before" | "after" = "after"): EditorBlock[] {
  const group = groupOf(blocks, id)!;
  const link = group.links.find((other) => other.id === id)!;
  return withoutBlock(blocks, id).flatMap((block) => {
    if (block.id !== group.id) return [block];
    return side === "before" ? [link, block] : [block, link];
  });
}

// One row up or down. A link that meets a group goes into it, and one at the end of its group comes out.
// Nothing where there is no way further.
export function stepBlock(blocks: EditorBlock[], id: string, dir: "up" | "down"): EditorBlock[] | undefined {
  const by = dir === "up" ? -1 : 1;
  const group = groupOf(blocks, id);
  if (group) {
    const at = group.links.findIndex((link) => link.id === id);
    if (!group.links[at + by]) return moveOutOfGroup(blocks, id, dir === "up" ? "before" : "after");
    return replaceBlock(blocks, { ...group, links: swapped(group.links, at, at + by) });
  }
  const at = blocks.findIndex((block) => block.id === id);
  const next = blocks[at + by];
  if (!next) return undefined;
  if (next.kind === "group" && blocks[at]!.kind === "link") return moveIntoGroup(blocks, id, next.id, dir === "up" ? "last" : "first");
  return swapped(blocks, at, at + by);
}
