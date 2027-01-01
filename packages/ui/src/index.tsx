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
  blocks: "M4 5h16v5H4zM4 14h16v5H4z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3.5V7M16 3.5V7",
  check: "M5 12.5l4.5 4.5L19 7.5",
  chevron: "M6 9l6 6 6-6",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5V12l3 2",
  close: "M7 7l10 10M17 7L7 17",
  copy: "M9 9h11v11H9zM15 9V4H4v11h5",
  download: "M12 4v12M7 11l5 5 5-5M5 20h14",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 11v5M12 7.8v.1",
  left: "M15 6l-6 6 6 6",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.3-1.3",
  mail: "M4 6h16v12H4zM4 7l8 6.5L20 7",
  open: "M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  people: "M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15.5c1.8.7 2.9 2.3 3.5 4.5",
  plus: "M12 5v14M5 12h14",
  right: "M9 6l6 6-6 6",
  sliders: "M4 8h8M17 8h3M14.5 5.5v5M4 16h3M12 16h8M9.5 13.5v5",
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

/** One of a few pictures to choose from, in a `Tiles`. `children` is the picture, or a short word. */
export const Tile = ({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: ReactNode }) => (
  <Button variant="bare" className="ui-tile" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
    {children}
  </Button>
);

/** `Tile`s under a label. `name` is what assistive technology calls them, when the label alone is not enough. */
export function Tiles({ label, name, errors, children }: { label: string; name?: string; errors?: string[]; children: ReactNode }) {
  const id = useId();
  return (
    <div className="ui-field">
      <span id={id} className="ui-label">{label}</span>
      <div role="group" aria-label={name} aria-labelledby={name === undefined ? id : undefined} className="ui-tiles">{children}</div>
      <FieldError errors={errors} />
    </div>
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

/** In place of a list with nothing in it. `action` adds the first item. `hint` says how items get there when nothing here adds them. */
export const EmptyState = ({ icon, title, hint, action }: { icon: string; title: string; hint?: string; action?: ReactNode }) => (
  <div className="ui-empty-state">
    <span className="ui-empty-state-icon"><Icon d={icon} /></span>
    <p className="ui-row-title">{title}</p>
    {hint && <p className="ui-hint">{hint}</p>}
    {action}
  </div>
);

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

type PagerProps = {
  page: number;
  pages: number;
  /** A link to another page of the list, made by the app's router. */
  link: (page: number, look: { className: string; "aria-label": string; title: string; children: ReactNode }) => ReactNode;
};

/** Under a list that is shown a page at a time. Nothing when there is only one page. */
export function Pager({ page, pages, link }: PagerProps) {
  if (pages <= 1) return null;
  const step = (to: number, label: string, icon: string) =>
    to < 1 || to > pages ? (
      <IconButton icon={icon} label={label} disabled />
    ) : (
      link(to, { className: buttonClass("secondary", true), "aria-label": label, title: label, children: <Icon d={icon} /> })
    );
  return (
    <nav aria-label="ページ" className="ui-pager">
      {step(page - 1, "前のページ", ICONS.left)}
      <span aria-current="page">{`${page} / ${pages}`}</span>
      {step(page + 1, "次のページ", ICONS.right)}
    </nav>
  );
}

// --- The frame of an admin ----------------------------------------------------------------------

/** The letters of the shp logo. The same drawing as site/img/logo.svg. */
const LOGO_LETTERS = "M20.82 49.01Q18.08 49.01 15.55 48.09Q13.03 47.17 11 45.05L14.63 41.04Q17.32 43.87 21.15 43.87Q22.94 43.87 23.65 43.42Q24.36 42.97 24.36 41.74Q24.36 41.23 24 40.82Q23.65 40.42 22.54 40.07Q21.43 39.72 19.21 39.29Q15.77 38.63 13.9 37.03Q12.04 35.42 12.04 32.21Q12.04 30.09 13.17 28.51Q14.3 26.93 16.26 26.05Q18.22 25.18 20.67 25.18Q26.05 25.18 29.36 28.2L26.1 32.45Q24.97 31.36 23.58 30.87Q22.18 30.37 20.77 30.37Q19.21 30.37 18.64 30.87Q18.08 31.36 18.08 32.02Q18.08 32.5 18.36 32.87Q18.64 33.25 19.59 33.6Q20.53 33.96 22.51 34.43Q26.43 35.33 28.44 37.14Q30.44 38.96 30.44 41.98Q30.44 45.52 27.73 47.27Q25.02 49.01 20.82 49.01ZM33.42 48.54V14.99H39.36V28.34Q40.02 27.12 41.49 26.17Q42.95 25.23 44.98 25.23Q48.52 25.23 50.76 27.49Q53 29.76 53 34.19V48.54H47.05V35.66Q47.05 33.16 46.09 31.88Q45.12 30.61 43.47 30.61Q41.67 30.61 40.52 31.91Q39.36 33.2 39.36 35.99V48.54Z";

/** The shp logo as the icon of the browser tab, for the <head> of every page. */
export const faviconLink = {
  rel: "icon",
  type: "image/svg+xml",
  href: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111"/><path fill="#fff" d="${LOGO_LETTERS}"/></svg>`)}`,
};

export const Mark = () => (
  <svg className="ui-mark" aria-hidden="true" width="28" height="28" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="14" fill="#111" />
    <path fill="#fff" d={LOGO_LETTERS} />
  </svg>
);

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
