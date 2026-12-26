import { THEME_KEYS, type ThemeKey } from "../src/domain/theme";

// The class prefix of each theme's elements. A new theme fails typecheck here, and then every test
// that loops over the themes covers it.
export const THEME_CLASSES: Record<ThemeKey, string> = { soft: "sk-soft", editorial: "sk-ed", pop: "sk-pop", mono: "sk-mono", night: "sk-night", pastel: "sk-pastel" };

export const themeClasses = THEME_KEYS.map((key) => [key, THEME_CLASSES[key]] as const);
