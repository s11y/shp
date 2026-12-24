import type { PageProps } from "../types";
import "./editorial.css";

export { editorialSections } from "./sections";

export function EditorialPage({ embedded, children }: PageProps) {
  return (
    <div className={embedded ? "sk-ed sk-embedded" : "sk-ed"}>
      <main className="sk-ed-main">{children}</main>
    </div>
  );
}
