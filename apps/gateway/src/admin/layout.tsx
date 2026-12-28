import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { Operator } from "../auth/session.ts";
import { managesMembers } from "../domain/member.ts";
import { passwordCss, passwordScript } from "../password-input.tsx";

const css = `
*{box-sizing:border-box}
body{margin:0;background:#f5f5f5;color:#111111;font:14px/1.6 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif}
a{color:inherit}
.root{display:flex;flex-direction:column;min-height:100vh}
aside{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:12px 16px;background:#fff;border-bottom:1px solid #e5e5e5}
.brand{display:flex;align-items:center;gap:10px;min-width:0;font-size:15px;font-weight:700}
.mark{width:28px;height:28px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#111111;color:#fff;font-weight:700}
nav{order:3;display:flex;flex-wrap:wrap;gap:2px;width:100%}
.nav-item{display:flex;align-items:center;gap:10px;min-height:40px;padding:0 10px;border:0;border-radius:8px;background:none;color:#555555;font:inherit;text-decoration:none;white-space:nowrap;cursor:pointer}
.nav-item:hover{background:#f5f5f5}
.nav-item[aria-current=page]{background:#eeeeee;color:#111111;font-weight:600}
.nav-item svg{flex:none}
.side-end{margin-left:auto;display:flex;flex-direction:column}
.me{display:none;padding:0 10px;font-size:12px;color:#666666;overflow-wrap:anywhere}
form{margin:0}
main{flex:1;min-width:0;padding:24px 16px 48px}
.page{display:flex;flex-direction:column;gap:20px;max-width:768px;margin:0 auto}
.page.narrow{max-width:576px}
h1{margin:0;font-size:22px}
h2{margin:0;font-size:15px}
.head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.card{display:flex;flex-direction:column;gap:16px;padding:20px;background:#fff;border:1px solid #e5e5e5;border-radius:12px}
.card.strong{border:1.5px solid #111111}
.muted{color:#666666}
.small{font-size:12px}
p{margin:0}
ul.list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.item{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid #e5e5e5;border-radius:10px;min-width:0}
.item .grow{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.title{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-weight:600;overflow-wrap:anywhere}
.break{overflow-wrap:anywhere}
.badge{display:inline-flex;align-items:center;width:fit-content;padding:2px 8px;border:1px solid #d4d4d4;border-radius:999px;background:#f5f5f5;font-size:12px;font-weight:600;white-space:nowrap}
.badge.dark{border-color:#111111;background:#111111;color:#fff}
.links{display:flex;flex-wrap:wrap;gap:4px 12px}
.links a{overflow-wrap:anywhere}
form.stack{display:flex;flex-direction:column;gap:16px}
label{display:block;margin-bottom:6px;font-size:13px;font-weight:600}
input,select{width:100%;min-height:40px;padding:0 12px;border:1px solid #d4d4d4;border-radius:8px;font:inherit;background:#fff;color:inherit}
/* The browser's own arrow sits against the edge. */
select{appearance:none;padding-right:36px;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%23666666' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") right 12px center no-repeat}
input:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid #111111;outline-offset:2px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 20px;border:0;border-radius:8px;background:#111111;color:#fff;font:inherit;font-weight:600;white-space:nowrap;cursor:pointer}
a.btn{text-decoration:none}
.btn:hover{background:#333}
.btn.danger{background:#B42A16}
.btn.danger:hover{background:#9a2312}
.btn.sub{min-height:36px;padding:0 14px;border:1px solid #d4d4d4;background:#fff;color:#111111}
.btn.sub:hover{background:#f5f5f5}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.btn.icon{width:36px;padding:0;color:#333333}
.btn.warn{border-color:#f0c4bd;color:#B42A16}
.btn.warn:hover{background:#fdf1ef}
.acts{display:flex;flex-wrap:wrap;gap:8px;padding-top:12px;border-top:1px solid #e5e5e5}
.acts details[open]{flex-basis:100%}
fieldset{margin:0;padding:0;border:0;min-width:0}
legend{margin-bottom:6px;padding:0;font-size:13px;font-weight:600}
.grants{display:flex;flex-direction:column;gap:8px}
.grant{display:flex;align-items:center;justify-content:space-between;gap:12px}
.grant label{margin:0;font-weight:400}
.grant select{width:auto;min-width:132px}
/* Owners and admins have every app, so the choice only shows for a member. */
form:not(:has([name=role] option[value=member]:checked)) .only-member{display:none}
form:has([name=role] option[value=member]:checked) .only-managers{display:none}
summary{list-style:none;cursor:pointer}
summary::-webkit-details-marker{display:none}
.member{display:flex;align-items:center;gap:12px;width:100%}
.item:has(>.edit[open]){padding:16px;border:1.5px solid #111111;background:#fafafa}
.adding{padding:16px;border:1.5px solid #111111;border-radius:10px;background:#fafafa}
h2.grow{flex:1;min-width:0}
.edit{width:100%}
.edit[open]>*+*{margin-top:16px}
.edit[open]>.member .when-closed,.edit:not([open])>.member .when-open{display:none}
.edit>.member:hover .btn{background:#f5f5f5}
.panel{display:flex;flex-direction:column;gap:12px;margin-top:8px;padding:12px;border:1px solid #e5e5e5;border-radius:10px;background:#fff}
.notice{padding:12px;border:1px solid #e5e5e5;border-radius:8px;background:#fff;font-weight:600}
.error{padding:12px;border:1px solid #C2341F;border-radius:8px;background:#FDF1EE;color:#B42A16;font-size:13px}
dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;margin:0}
dd{margin:0;overflow-wrap:anywhere}
dt{color:#666666}
code{padding:2px 8px;border-radius:4px;background:#f5f5f5;font:16px ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere;user-select:all}
@media (min-width:768px){
.root{flex-direction:row}
aside{width:240px;flex:none;flex-direction:column;flex-wrap:nowrap;align-items:stretch;gap:24px;padding:24px 16px;border-bottom:0;border-right:1px solid #e5e5e5}
.brand{padding:0 8px}
nav{order:0;width:auto;flex-direction:column;flex-wrap:nowrap}
.side-end{margin:auto 0 0}
.me{display:block}
main{padding:28px 32px 48px}
.item{flex-direction:row;align-items:center;gap:16px}
}
`;

type Icon = "dashboard" | "members" | "account";

const ICONS: Record<Icon, Child> = {
  dashboard: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  members: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15.5c1.8.7 2.9 2.3 3.5 4.5" />
    </>
  ),
  account: (
    <>
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
};

function NavIcon(props: { icon: Icon }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
      {ICONS[props.icon]}
    </svg>
  );
}

export type Section = "dashboard" | "members" | "account";

const NAV: { section: Section; href: string; label: string; managers?: true }[] = [
  { section: "dashboard", href: "/_gateway/", label: "ダッシュボード" },
  { section: "members", href: "/_gateway/members", label: "メンバー", managers: true },
  { section: "account", href: "/_gateway/account", label: "アカウント" },
];

export function AdminLayout(props: { title: string; section: Section; operator: Operator; children: Child }) {
  return (
    <html lang="ja">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title} | shp</title>
        <style>{raw(css + passwordCss)}</style>
      </head>
      <body>
        <div class="root">
          <aside>
            <div class="brand">
              <div class="mark" aria-hidden="true">S</div>
              <span>shp</span>
            </div>
            <nav aria-label="管理メニュー">
              {NAV.filter((item) => !item.managers || managesMembers(props.operator.membership.role)).map((item) => (
                <a class="nav-item" href={item.href} aria-current={item.section === props.section ? "page" : undefined}>
                  <NavIcon icon={item.section} />
                  {item.label}
                </a>
              ))}
            </nav>
            <div class="side-end">
              <span class="me">{props.operator.name}</span>
              <form method="post" action="/_gateway/logout">
                <button type="submit" class="nav-item">ログアウト</button>
              </form>
            </div>
          </aside>
          <main>{props.children}</main>
        </div>
        {passwordScript}
      </body>
    </html>
  );
}
