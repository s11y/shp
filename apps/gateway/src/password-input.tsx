import { Button, Field, Input } from "@shp/ui";

// One delegated listener for every toggle on the page. Without JS the button stays hidden.
export const passwordScript = `
document.querySelectorAll(".pw-toggle").forEach(function (b) { b.hidden = false; });
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest(".pw-toggle");
  if (!b) return;
  var input = document.getElementById(b.getAttribute("aria-controls"));
  var show = b.getAttribute("aria-pressed") !== "true";
  input.type = show ? "text" : "password";
  b.setAttribute("aria-pressed", String(show));
  b.setAttribute("aria-label", show ? "パスワードを隠す" : "パスワードを表示");
});
`;

const Eye = (props: { className: string; d: string }) => (
  <svg className={`ui-icon ${props.className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={props.d} />
  </svg>
);

/** A password with a button that shows it. The name is the id. */
export function PasswordField(props: { id: string; label: string; autoComplete: string; error?: string }) {
  return (
    <Field
      id={props.id}
      label={props.label}
      errors={props.error ? [props.error] : undefined}
      control={(tie) => (
        <div className="pw">
          <Input name={props.id} type="password" autoComplete={props.autoComplete} required {...tie} />
          <Button variant="bare" className="pw-toggle" aria-controls={props.id} aria-pressed="false" aria-label="パスワードを表示" hidden>
            <Eye className="eye" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0" />
            <Eye className="eye-off" d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
          </Button>
        </div>
      )}
    />
  );
}
