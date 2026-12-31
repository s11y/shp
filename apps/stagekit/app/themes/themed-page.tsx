import type { ComponentType, CSSProperties } from "react";
import { COVER_ID, isPinned, type BlockOf, type Section } from "../../src/domain/section";
import type { ThemeChoice, ThemeSettings } from "../../src/domain/theme";
import { mediaPath } from "../storefront/media";
import { BlockImg } from "./block-img";
import { fontHref, FONTS, fontStyle } from "./fonts";
import { THEMES } from "./index";
import { PAGE_COLORS } from "./page-vars";
import type { PageProps } from "./types";
import "./themed-page.css";

// Sections[type] is correlated with the section by construction; TypeScript cannot follow that.
type AnySectionComponent = ComponentType<{ section: Section; avatarSrc?: string | null }>;

export type PageBackground = { src: string; dim: number };

function photoStyle({ src, dim }: PageBackground): CSSProperties {
  const shade = `rgb(0 0 0 / ${dim}%)`;
  return { backgroundImage: `linear-gradient(${shade}, ${shade}), url(${JSON.stringify(src)})` };
}

export function rootProps({ font, buttonShape, buttonFill }: ThemeSettings): PageProps["rootProps"] {
  return { style: font && fontStyle(FONTS[font]), "data-button-shape": buttonShape, "data-button-fill": buttonFill };
}

type RepeatProps = { theme: ThemeChoice["themeKey"]; sections: Section[] };

const linksOf = (sections: Section[]) =>
  sections.flatMap((section) => (section.type === "blocks" ? section.blocks.filter((block): block is BlockOf<"link"> => block.kind === "link") : []));

const pageColor = (theme: ThemeChoice["themeKey"]) => ({ "--sk-page-color": PAGE_COLORS[theme] }) as CSSProperties;

// Links of the page once more. Drawn by the theme's own blocks section, so that they look and count clicks
// like the links they repeat.
function RepeatedLinks({ theme, links }: { theme: ThemeChoice["themeKey"]; links: BlockOf<"link">[] }) {
  const Blocks = THEMES[theme].Sections.blocks;
  return <Blocks section={{ type: "blocks", blocks: links.map((link) => ({ ...link, icon: undefined, image: undefined })) }} />;
}

// The pinned links, in a bar that stays at the bottom of the screen.
function PinnedBar({ theme, sections }: RepeatProps) {
  const links = linksOf(sections).filter(isPinned);
  if (links.length === 0) return null;
  return (
    <nav className="sk-pinned" aria-label="画面下のリンク" style={pageColor(theme)}>
      <RepeatedLinks theme={theme} links={links} />
    </nav>
  );
}

// The photo across the top of the page, with the words and the button on it.
function CoverPhoto({ theme, sections }: RepeatProps) {
  const profile = sections.find((section) => section.type === "profile");
  if (!profile?.cover) return null;
  const { image, text, linkId } = profile.cover;
  // Not there while the link is outside its period.
  const link = linksOf(sections).find(({ id }) => id === linkId);
  return (
    <div className="sk-cover">
      <BlockImg id={COVER_ID} image={image} shape="cover" alt={profile.displayName} eager />
      {text || link ? (
        <div className="sk-cover-body">
          {text ? <p className="sk-cover-text">{text}</p> : null}
          {link ? (
            <div className="sk-cover-link" style={pageColor(theme)}>
              <RepeatedLinks theme={theme} links={[link]} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// The one place a theme is chosen: the public page and the admin previews all render here.
export function ThemedPage({
  theme,
  sections,
  avatarSrc,
  background,
  embedded = false,
}: {
  theme: ThemeChoice;
  sections: Section[];
  avatarSrc?: string | null;
  // Lets the admin preview show a picked file that has no key yet.
  // undefined means "use the theme settings", null means "no background".
  background?: PageBackground | null;
  embedded?: boolean;
}) {
  const { Page, Sections, fontsHref } = THEMES[theme.themeKey];
  const font = theme.settings.font ? FONTS[theme.settings.font] : undefined;
  const saved = theme.settings.background;
  const photo =
    background !== undefined ? background : saved ? { src: mediaPath(saved.key), dim: saved.dim } : null;
  const page = (
    <Page embedded={embedded} rootProps={rootProps(theme.settings)}>
      <CoverPhoto theme={theme.themeKey} sections={sections} />
      {sections.map((section, i) => {
        const Component = Sections[section.type] as AnySectionComponent;
        return <Component key={i} section={section} avatarSrc={avatarSrc} />;
      })}
      <PinnedBar theme={theme.themeKey} sections={sections} />
    </Page>
  );
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      {/* React holds a commit until a new stylesheet with a precedence has loaded, which would delay
          the choice made in the admin. The previews therefore leave theirs where they are drawn. */}
      <link rel="stylesheet" href={font ? fontHref(font) : fontsHref} precedence={embedded ? undefined : "default"} />
      {photo ? (
        // Each theme's CSS styles its own content for `.sk-photo`.
        <div className={embedded ? "sk-photo sk-embedded" : "sk-photo"} style={photoStyle(photo)}>
          {page}
        </div>
      ) : (
        page
      )}
    </>
  );
}
