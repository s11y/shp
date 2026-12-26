import type { PageProps } from "../types";
import "./pop.css";

export { popSections } from "./sections";

export function PopPage({ embedded, style, children }: PageProps) {
  return (
    <div className={embedded ? "sk-pop sk-embedded" : "sk-pop"} style={style}>
      <main className="sk-pop-main">{children}</main>
    </div>
  );
}
