import type { ComponentType } from "react";
import type { BlockOf } from "../../src/domain/section";
import type { BlockComponents } from "./types";

// A theme's own heading and links. In a list they stand among the other blocks as if there were no group.
export function GroupView({ block, heading: Heading, link }: { block: BlockOf<"group"> } & Pick<BlockComponents, "heading" | "link">) {
  const Link: ComponentType<{ block: BlockOf<"link"> }> = link;
  // Only in the admin preview: a link just added has neither yet.
  const links = block.links.filter(({ label, url }) => label && url).map((item) => <Link key={item.id} block={item} />);
  if (links.length === 0) return null;
  return (
    <>
      {block.title ? <Heading block={{ kind: "heading", id: block.id, text: block.title }} /> : null}
      {block.layout === "grid" ? <div className="sk-group-grid">{links}</div> : links}
    </>
  );
}
