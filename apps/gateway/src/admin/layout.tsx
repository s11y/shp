import { AdminShell, Brand, BRAND_LINK, Icon, NAV_ITEM, Page, PageHead } from "@shp/ui";
import type { ReactNode } from "react";
import type { Operator } from "../auth/session.ts";
import { Document } from "../document.tsx";
import { managesMembers } from "../domain/member.ts";

export type Section = "dashboard" | "members" | "account";

const NAV: { section: Section; href: string; label: string; icon: string; managers?: true }[] = [
  { section: "dashboard", href: "/_gateway/", label: "ダッシュボード", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { section: "members", href: "/_gateway/members", label: "メンバー", managers: true, icon: "M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5M16 4.5a3.5 3.5 0 0 1 0 7M18 15.5c1.8.7 2.9 2.3 3.5 4.5" },
  { section: "account", href: "/_gateway/account", label: "アカウント", icon: "M4 10h16v10H4zM8 10V7a4 4 0 0 1 8 0v3" },
];

export function AdminLayout(props: { title: string; section: Section; operator: Operator; children: ReactNode }) {
  return (
    <Document title={`${props.title} | shp`}>
      <AdminShell
        brand={<a href="/_gateway/" className={BRAND_LINK}><Brand name="shp" /></a>}
        operator={props.operator}
        nav={NAV.filter((item) => !item.managers || managesMembers(props.operator.membership.role)).map((item) => (
          <a key={item.section} className={NAV_ITEM} href={item.href} aria-current={item.section === props.section ? "page" : undefined}>
            <Icon d={item.icon} />
            {item.label}
          </a>
        ))}
      >
        <Page>
          <PageHead title={props.title} />
          {props.children}
        </Page>
      </AdminShell>
    </Document>
  );
}
