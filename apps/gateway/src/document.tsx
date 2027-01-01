import uiCss from "@shp/ui/ui.css";
import { faviconLink, fontLinks } from "@shp/ui";
import type { Context } from "hono";
import { createContext, useContext, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RouteEnv } from "./env.ts";
import gatewayCss from "./gateway.css";
import { passwordScript } from "./password-input.tsx";
import { saveScript } from "./save-button.ts";

const TabTitle = createContext("shp");

export function Document(props: { children: ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{useContext(TabTitle)}</title>
        <link {...faviconLink} />
        {fontLinks.map((link) => <link key={link.href} {...link} />)}
        <style dangerouslySetInnerHTML={{ __html: uiCss + gatewayCss }} />
      </head>
      <body className="ui-root">
        {props.children}
        <script dangerouslySetInnerHTML={{ __html: passwordScript + saveScript }} />
      </body>
    </html>
  );
}

export const renderPage = (c: Context<RouteEnv>, page: ReactElement): string =>
  `<!DOCTYPE html>${renderToStaticMarkup(<TabTitle value={c.get("appId") ?? "shp"}>{page}</TabTitle>)}`;
