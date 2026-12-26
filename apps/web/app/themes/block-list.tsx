import type { ComponentType } from "react";
import type { Block } from "../../src/domain/section";
import type { BlockComponents } from "./types";

export function BlockList({ blocks, components }: { blocks: Block[]; components: BlockComponents }) {
  return blocks.map((block) => {
    // components[kind] is correlated with the block by construction; TypeScript cannot follow that.
    const Component = components[block.kind] as ComponentType<{ block: Block }>;
    return <Component key={block.id} block={block} />;
  });
}
