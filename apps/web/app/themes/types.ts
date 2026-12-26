import type { ComponentType, CSSProperties, ReactNode } from "react";
import type { BlockKind, BlockOf, Section } from "../../src/domain/section";
import type { ButtonFill, ButtonShape } from "../../src/domain/theme";

// `avatarSrc` lets the admin preview show a picked file that has no key yet.
// undefined means "use the key", null means "no avatar".
export type SectionProps<T extends Section["type"]> = { section: Extract<Section, { type: T }> } & (T extends "profile"
  ? { avatarSrc?: string | null }
  : unknown);

// A new member of the Section union fails typecheck in every theme until it has a component.
export type SectionComponents = {
  [T in Section["type"]]: ComponentType<SectionProps<T>>;
};

// A new kind of block fails typecheck in every theme until it has a component.
export type BlockComponents = {
  [K in BlockKind]: ComponentType<{ block: BlockOf<K> }>;
};

export type PageProps = {
  // Inside the admin preview the page fits its content instead of filling the viewport.
  embedded: boolean;
  // The owner's choices, for the page's root. Each is absent while unchosen.
  rootProps: {
    // The chosen font's variables.
    style?: CSSProperties;
    "data-button-shape"?: ButtonShape;
    "data-button-fill"?: ButtonFill;
  };
  children: ReactNode;
};

export type ThemeDefinition = {
  label: string;
  // The preset colors of the link color choice.
  colorPresets: readonly [string, string, string];
  // The preset colors of the profile text color choice, readable on the theme's page color.
  textPresets: readonly [string, string, string];
  // What an unset link color looks like, for the link editor's color picker.
  linkDefault: string;
  // The page color and the display name's color as each theme's CSS sets them, for the text color choice.
  background: string;
  textDefault: string;
  fontsHref: string;
  Page: ComponentType<PageProps>;
  Sections: SectionComponents;
};
