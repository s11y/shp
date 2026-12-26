import type { PageProps } from "../types";
import "./soft.css";

export { softSections } from "./sections";

export function SoftPage({ embedded, rootProps, children }: PageProps) {
  return (
    <div className={embedded ? "sk-soft sk-embedded" : "sk-soft"} {...rootProps}>
      <main className="sk-soft-main">{children}</main>
    </div>
  );
}
