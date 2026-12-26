import type { PageProps } from "../types";
import "./pop.css";

export { popSections } from "./sections";

export function PopPage({ embedded, rootProps, children }: PageProps) {
  return (
    <div className={embedded ? "sk-pop sk-embedded" : "sk-pop"} {...rootProps}>
      <main className="sk-pop-main">{children}</main>
    </div>
  );
}
