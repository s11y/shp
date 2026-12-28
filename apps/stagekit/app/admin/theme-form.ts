import { z } from "zod";
import { Background, DEFAULT_BACKGROUND_DIM, ThemeKey, ThemeSettings, type ThemeChoice } from "../../src/domain/theme";
import type { FieldErrors } from "@shp/ui/flash";

// The theme's fields as the editor posts them, the background image aside.
const ThemeForm = z.object({
  themeKey: ThemeKey,
  dim: Background.shape.dim,
  font: ThemeSettings.shape.font,
  buttonShape: ThemeSettings.shape.buttonShape,
  buttonFill: ThemeSettings.shape.buttonFill,
});
export type ThemeForm = z.infer<typeof ThemeForm>;

// Where the errors of a save show: these on the design tab, all others on the content tab.
const DESIGN_FIELDS = new Set([...Object.keys(ThemeForm.shape), "background"]);
export const isDesignField = (field: string) => DESIGN_FIELDS.has(field);

// A form without a field keeps the saved choice. The empty value is the choice of the theme's own.
export function readThemeForm(form: FormData, { themeKey, settings }: ThemeChoice): { theme?: ThemeForm; errors: FieldErrors } {
  const chosen = (name: "font" | "buttonShape" | "buttonFill") => (form.has(name) ? String(form.get(name)) || undefined : settings[name]);
  const parsed = ThemeForm.safeParse({
    themeKey: form.has("themeKey") ? String(form.get("themeKey")) : themeKey,
    dim: form.has("dim") ? Number(form.get("dim")) : (settings.background?.dim ?? DEFAULT_BACKGROUND_DIM),
    font: chosen("font"),
    buttonShape: chosen("buttonShape"),
    buttonFill: chosen("buttonFill"),
  });
  if (parsed.success) return { theme: parsed.data, errors: {} };
  const errors: FieldErrors = {};
  for (const issue of parsed.error.issues) (errors[String(issue.path.at(-1))] ??= []).push(issue.message);
  return { errors };
}
