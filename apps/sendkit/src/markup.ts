// The few marks a campaign's text can have: "# heading", "- item", **bold**, [words](https://…) and bare URLs.

export type Inline = { kind: "text" | "bold"; text: string } | { kind: "link"; text: string; href: string } | { kind: "break" };
export type Block = { kind: "heading" | "paragraph"; content: Inline[] } | { kind: "list"; items: Inline[][] };

const INLINE = /\*\*(?<bold>[^*\n]+)\*\*|\[(?<label>[^\]\n]+)\]\((?<target>https?:\/\/[^\s)]+)\)|(?<url>https?:\/\/[\w\-.~:/?#@!$&'*+,;=%]*[\w\-~/#=&%])/g;

function inline(text: string): Inline[] {
  const parts: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) parts.push({ kind: "text", text: text.slice(at, match.index) });
    const { bold, label, target, url } = match.groups!;
    if (bold) parts.push({ kind: "bold", text: bold });
    else parts.push({ kind: "link", text: label ?? url!, href: target ?? url! });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
  return parts;
}

export function parseMarkup(source: string): Block[] {
  const blocks: Block[] = [];
  let open: Block | null = null;
  for (const line of source.split(/\r\n|\r|\n/)) {
    if (!line.trim()) {
      open = null;
    } else if (line.startsWith("# ")) {
      blocks.push({ kind: "heading", content: inline(line.slice(2)) });
      open = null;
    } else if (/^[-・] ?\S/.test(line) && !/^--/.test(line)) {
      const item = inline(line.replace(/^[-・] ?/, ""));
      if (open?.kind === "list") open.items.push(item);
      else blocks.push((open = { kind: "list", items: [item] }));
    } else if (open?.kind === "paragraph") {
      open.content.push({ kind: "break" }, ...inline(line));
    } else {
      blocks.push((open = { kind: "paragraph", content: inline(line) }));
    }
  }
  return blocks;
}
