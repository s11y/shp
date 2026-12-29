// The parts every admin screen is made of. They hold no state, so the gateway can render them to plain HTML.
import { Children, useId, type ComponentProps, type ReactNode } from "react";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export const fontLinks = [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
  { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Noto+Sans+JP:wght@400;500;700&display=swap" },
];

// --- Icons --------------------------------------------------------------------------------------

export const ICONS = {
  alert: "M12 4L2.5 20h19ZM12 10v4.5M12 17.2v.1",
  calendar: "M4 6h16v14H4zM4 10h16M8 3.5V7M16 3.5V7",
  check: "M5 12.5l4.5 4.5L19 7.5",
  chevron: "M6 9l6 6 6-6",
  close: "M7 7l10 10M17 7L7 17",
  copy: "M9 9h11v11H9zM15 9V4H4v11h5",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 11v5M12 7.8v.1",
  left: "M15 6l-6 6 6 6",
  open: "M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  plus: "M12 5v14M5 12h14",
  right: "M9 6l6 6-6 6",
  updown: "M8 9.5l4-4 4 4M8 14.5l4 4 4-4",
  trash: "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5",
  upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
};

/** A stroke icon from its path on a 24px grid. What it means is said by the control around it. */
export function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" className="ui-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

// --- Buttons ------------------------------------------------------------------------------------

/**
 * `primary` is the one action a screen is for. `danger` starts something destructive, `destroy` does it.
 * `bare` has no look: it is for a control that is not a button to the eye, such as a day in a calendar.
 */
export type ButtonVariant = "primary" | "secondary" | "danger" | "destroy" | "text" | "bare";

/** The look of a button, for a link. */
export const buttonClass = (variant: ButtonVariant = "secondary", icon = false) =>
  variant === "bare" ? "ui-bare" : cx("ui-button", variant !== "secondary" && `ui-button-${variant}`, icon && "ui-button-icon");

type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant };

export function Button({ variant, className, type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={cx(buttonClass(variant), className)} {...rest} />;
}

export function IconButton({ variant, icon, label, title = label, className, type = "button", ...rest }: Omit<ButtonProps, "children" | "aria-label"> & { icon: string; label: string }) {
  return (
    <button type={type} aria-label={label} title={title} className={cx(buttonClass(variant, true), className)} {...rest}>
      <Icon d={icon} />
    </button>
  );
}

/** An "i" beside `label` that shows a short explanation when it is pressed. For what a clear name cannot say. */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <Button variant="bare" className="ui-info" aria-label={`${label}の説明`} popoverTarget={id}><Icon d={ICONS.info} /></Button>
      <span id={id} popover="auto" className="ui-info-panel">{children}</span>
    </>
  );
}

// --- Fields -------------------------------------------------------------------------------------

export const Input = ({ className, ...rest }: ComponentProps<"input">) => <input className={cx("ui-input", className)} {...rest} />;
export const Select = ({ className, ...rest }: ComponentProps<"select">) => <select className={cx("ui-input", className)} {...rest} />;

type Labelled = { name: string; label: string; info?: ReactNode; hint?: ReactNode; errors?: string[] };

/** Nothing when there are no errors. */
export const FieldError = ({ id, errors }: { id?: string; errors?: string[] }) => (errors?.length ? <p id={id} className="ui-error-text">{errors.join(" ")}</p> : null);

/** A label over a control, with its hint and its errors tied to it. `control` gets the attributes that tie them. */
export function Field({ id, label, info, hint, errors, control }: Omit<Labelled, "name"> & { id: string; control: (tie: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const failed = Boolean(errors?.length);
  const describedBy = cx(hint !== undefined && `${id}-hint`, failed && `${id}-error`);
  return (
    <div className="ui-field">
      <div className="ui-named">
        <label htmlFor={id} className="ui-label">{label}</label>
        {info !== undefined && <Info label={label}>{info}</Info>}
      </div>
      {control({ id, "aria-invalid": failed || undefined, "aria-describedby": describedBy || undefined })}
      {hint !== undefined && <p id={`${id}-hint`} className="ui-hint">{hint}</p>}
      <FieldError id={`${id}-error`} errors={errors} />
    </div>
  );
}

/** `prefix` is a fixed text in front of what is typed, such as the start of an address. */
export function TextField({ id, name, label, info, hint, errors, prefix, ...input }: Labelled & Omit<ComponentProps<"input">, "name">) {
  const control = (tie: object) => <Input name={name} type="text" {...input} {...tie} />;
  return <Field id={id ?? name} label={label} info={info} hint={hint} errors={errors} control={(tie) => (prefix ? <div className="ui-prefixed"><span>{prefix}</span>{control(tie)}</div> : control(tie))} />;
}

export function TextArea({ id, name, label, info, hint, errors, rows = 3, ...input }: Labelled & Omit<ComponentProps<"textarea">, "name">) {
  return <Field id={id ?? name} label={label} info={info} hint={hint} errors={errors} control={(tie) => <textarea className="ui-input" name={name} rows={rows} {...input} {...tie} />} />;
}

export function SelectField({ id, name, label, info, hint, errors, ...select }: Labelled & Omit<ComponentProps<"select">, "name">) {
  return <Field id={id ?? name} label={label} info={info} hint={hint} errors={errors} control={(tie) => <Select name={name} {...select} {...tie} />} />;
}

export const CheckField = ({ label, className, ...input }: { label: ReactNode } & ComponentProps<"input">) => (
  <label className={cx("ui-check", className)}>
    <input type="checkbox" {...input} />
    {label}
  </label>
);

// --- Surfaces -----------------------------------------------------------------------------------

type CardProps = { id?: string; title: string; info?: ReactNode; hint?: ReactNode; action?: ReactNode; strong?: boolean; role?: string; children?: ReactNode };

export function Card({ id, title, info, hint, action, strong, role, children }: CardProps) {
  const auto = useId();
  return (
    <section aria-labelledby={id ?? auto} role={role} className={cx("ui-card", strong && "ui-card-strong")}>
      <div className="ui-head">
        <div>
          <div className="ui-named">
            <h2 id={id ?? auto} className="ui-card-title">{title}</h2>
            {info !== undefined && <Info label={title}>{info}</Info>}
          </div>
          {hint !== undefined && <p className="ui-hint">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The column a screen's cards stand in. */
export const Page = ({ children }: { children: ReactNode }) => <div className="ui-page">{children}</div>;

/** Where this screen is: links to the screens above it, then its own name. It goes above `PageHead`. */
export const Breadcrumb = ({ current, children }: { current: ReactNode; children: ReactNode }) => (
  <nav aria-label="パンくずリスト">
    <ol className="ui-breadcrumb">
      {Children.map(children, (link) => <li>{link}<Icon d={ICONS.right} /></li>)}
      <li aria-current="page">{current}</li>
    </ol>
  </nav>
);

/** The top of a screen: its name, and what can be done to all of it. */
export const PageHead = ({ title, children }: { title: ReactNode; children?: ReactNode }) => (
  <header className="ui-head ui-page-head">
    <h1 className="ui-title">{title}</h1>
    {children}
  </header>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="ui-empty">{children}</p>;

export const Notice = (props: { role?: string; children: ReactNode }) => <p className="ui-notice" {...props} />;

/** Nothing when there is no error. */
export const ErrorNote = ({ children }: { children?: ReactNode }) => (children ? <p role="alert" className="ui-notice ui-notice-error">{children}</p> : null);

export const Badge = ({ tone, children }: { tone?: "dark" | "warn"; children: ReactNode }) => <span className={cx("ui-badge", tone && `ui-badge-${tone}`)}>{children}</span>;

// --- Lists --------------------------------------------------------------------------------------

export const Rows = ({ ordered, children }: { ordered?: boolean; children: ReactNode }) => (ordered ? <ol className="ui-rows">{children}</ol> : <ul className="ui-rows">{children}</ul>);

/** One entry. `open` is the look of an entry being edited. `wrap` puts its buttons below it on a phone. */
export const Row = ({ open, wrap, className, ...rest }: { open?: boolean; wrap?: boolean } & ComponentProps<"li">) => (
  <li className={cx("ui-row", wrap && "ui-row-wrap", open && "ui-row-open", className)} {...rest} />
);

/** `truncate` keeps each line to one. */
export const RowMain = ({ title, sub, truncate, children }: { title: ReactNode; sub?: ReactNode; truncate?: boolean; children?: ReactNode }) => (
  <div className="ui-row-main">
    <span className={cx("ui-row-title", truncate && "ui-truncate")}>{title}</span>
    {sub ? <span className={cx("ui-row-sub", truncate && "ui-truncate")}>{sub}</span> : null}
    {children}
  </div>
);

export const RowFoot = ({ children }: { children: ReactNode }) => <div className="ui-row-foot">{children}</div>;

// --- The frame of an admin ----------------------------------------------------------------------

export const Mark = () => <span className="ui-mark" aria-hidden="true">S</span>;

export const Brand = ({ name }: { name: string }) => (
  <div className="ui-brand">
    <Mark />
    <span className="ui-truncate">{name}</span>
  </div>
);

/** For the link around the `Brand` in `brand`. It goes to the first screen of the admin. */
export const BRAND_LINK = "ui-brand-link ui-focus";

/** For the links in `nav` and `end`. The one with aria-current="page" is the open screen. */
export const NAV_ITEM = "ui-nav-item";

type ShellProps = { brand: ReactNode; operator: { email: string }; nav: ReactNode; end?: ReactNode; className?: string; children: ReactNode };

export function AdminShell({ brand, operator, nav, end, className, children }: ShellProps) {
  return (
    <div className={cx("ui-shell", className)}>
      <aside className="ui-side">
        {brand}
        <nav aria-label="管理メニュー" className="ui-nav">{nav}</nav>
        <div className="ui-side-end">
          {end && <div className="ui-side-links">{end}</div>}
          <button type="button" className={cx(NAV_ITEM, "ui-user")} popoverTarget="user-menu">
            <span className="ui-truncate">{operator.email}</span>
            <Icon d={ICONS.updown} />
          </button>
          {/* A popover opens and closes without a script, which the gateway's pages need. */}
          <div id="user-menu" popover="auto" className="ui-user-menu">
            <form method="post" action="/_gateway/logout">
              <button type="submit" className={NAV_ITEM}>ログアウト</button>
            </form>
          </div>
        </div>
      </aside>
      <main className="ui-main">{children}</main>
    </div>
  );
}
