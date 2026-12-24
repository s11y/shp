import type { PageProps } from "../types";
import "./pop.css";

export { popSections } from "./sections";

export function PopPage({ embedded, children }: PageProps) {
  return (
    <div className={embedded ? "sk-pop sk-embedded" : "sk-pop"}>
      <main className="sk-pop-main">{children}</main>
    </div>
  );
}
