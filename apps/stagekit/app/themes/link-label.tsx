import type { BlockOf } from "../../src/domain/section";
import { LinkMark } from "../storefront/icons";

// The label of a link, after its icon when it has one. `className` is the theme's.
export function LinkLabel({ block, className }: { block: BlockOf<"link">; className: string }) {
  if (!block.icon) return <span className={className}>{block.label}</span>;
  return (
    <span className={`${className} sk-icon-label`}>
      <LinkMark icon={block.icon} />
      <span>{block.label}</span>
    </span>
  );
}
