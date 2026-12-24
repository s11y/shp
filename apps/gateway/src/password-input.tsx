import { raw } from "hono/html";

export const passwordCss = `
.pw{position:relative}
.pw input{padding-right:44px}
.pw .pw-toggle{position:absolute;top:0;right:0;width:40px;height:40px;min-height:0;padding:0;display:flex;align-items:center;justify-content:center;border:0;border-radius:8px;background:transparent;color:#666666;cursor:pointer}
.pw .pw-toggle[hidden]{display:none}
.pw .pw-toggle:hover{background:transparent;color:#111111}
.pw .pw-toggle svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.pw .pw-toggle .eye-off,.pw .pw-toggle[aria-pressed="true"] .eye{display:none}
.pw .pw-toggle[aria-pressed="true"] .eye-off{display:block}
`;

// One delegated listener for every toggle on the page. Without JS the button stays hidden.
export const passwordScript = raw(`<script>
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
</script>`);

export function PasswordInput(props: {
  id: string;
  autocomplete: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div class="pw">
      <input
        id={props.id}
        name={props.id}
        type="password"
        autocomplete={props.autocomplete}
        required
        aria-invalid={props.invalid ? "true" : undefined}
        aria-describedby={props.describedBy}
      />
      <button type="button" class="pw-toggle" aria-controls={props.id} aria-pressed="false" aria-label="パスワードを表示" hidden>
        <svg class="eye" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <svg class="eye-off" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          <path d="M3 3l18 18" />
        </svg>
      </button>
    </div>
  );
}
