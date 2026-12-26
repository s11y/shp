import type { ThemeKey } from "../../src/domain/theme";
import { EditorialPage, editorialSections } from "./editorial";
import { MonoPage, monoSections } from "./mono";
import { NightPage, nightSections } from "./night";
import { PAGE_COLORS } from "./page-vars";
import { PastelPage, pastelSections } from "./pastel";
import { PopPage, popSections } from "./pop";
import { SoftPage, softSections } from "./soft";
import type { ThemeDefinition } from "./types";

export const THEMES: Record<ThemeKey, ThemeDefinition> = {
  soft: {
    label: "やわらか",
    colorPresets: ["#B4533A", "#5B7F6B", "#6A5FA8"],
    textPresets: ["#B4533A", "#5B7F6B", "#6A5FA8"],
    linkDefault: "#ffffff",
    background: PAGE_COLORS.soft,
    textDefault: "#3b2f2a",
    fontsHref: "https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700&display=swap",
    Page: SoftPage,
    Sections: softSections,
  },
  editorial: {
    label: "エディトリアル",
    colorPresets: ["#9A3B2E", "#1F4E79", "#1A1A1A"],
    textPresets: ["#9A3B2E", "#1F4E79", "#1A1A1A"],
    // Rows are unfilled, so this is the paper color.
    linkDefault: "#f5f3ee",
    background: PAGE_COLORS.editorial,
    textDefault: "#1a1a1a",
    fontsHref:
      "https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;800&family=Noto+Sans+JP:wght@400;500&display=swap",
    Page: EditorialPage,
    Sections: editorialSections,
  },
  pop: {
    label: "ポップ",
    colorPresets: ["#FFE14D", "#A8E6CF", "#FFC6D9"],
    textPresets: ["#2F5FE0", "#C2185B", "#1B5E20"],
    linkDefault: "#ffffff",
    background: PAGE_COLORS.pop,
    textDefault: "#111111",
    fontsHref:
      "https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=Zen+Kaku+Gothic+New:wght@500;700;900&display=swap",
    Page: PopPage,
    Sections: popSections,
  },
  mono: {
    label: "モノクロ",
    colorPresets: ["#111111", "#6E6E6E", "#E6E6E6"],
    textPresets: ["#555555", "#1F3A5F", "#7A2E2E"],
    linkDefault: "#ffffff",
    background: PAGE_COLORS.mono,
    textDefault: "#111111",
    fontsHref: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+JP:wght@400;500;600&display=swap",
    Page: MonoPage,
    Sections: monoSections,
  },
  night: {
    label: "ナイト",
    colorPresets: ["#9DB8FF", "#FFD38A", "#F2A7C8"],
    textPresets: ["#9DB8FF", "#FFD38A", "#8FE3C8"],
    linkDefault: "#1c2440",
    background: PAGE_COLORS.night,
    textDefault: "#eef1fa",
    fontsHref: "https://fonts.googleapis.com/css2?family=M+PLUS+1:wght@400;500;700&display=swap",
    Page: NightPage,
    Sections: nightSections,
  },
  pastel: {
    label: "パステル",
    colorPresets: ["#FFC9DC", "#D9CCFF", "#BFE9DD"],
    textPresets: ["#A3305F", "#5A45A8", "#1C6660"],
    linkDefault: "#ffffff",
    background: PAGE_COLORS.pastel,
    textDefault: "#463754",
    fontsHref: "https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;800&display=swap",
    Page: PastelPage,
    Sections: pastelSections,
  },
};
