import type { ComponentType, CSSProperties } from "react";
import type { Section } from "../../src/domain/section";
import type { ThemeChoice, ThemeSettings } from "../../src/domain/theme";
import { mediaPath } from "../storefront/media";
import { fontHref, FONTS, fontStyle } from "./fonts";
import { THEMES } from "./index";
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
      {sections.map((section, i) => {
        const Component = Sections[section.type] as AnySectionComponent;
        return <Component key={i} section={section} avatarSrc={avatarSrc} />;
      })}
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
