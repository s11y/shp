import uiCss from "@shp/ui/ui.css";
import { fontLinks } from "@shp/ui";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import gatewayCss from "./gateway.css";
import { passwordScript } from "./password-input.tsx";

export function Document(props: { title: string; children: ReactNode }) {
  return (
    <html lang="ja">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title}</title>
        {fontLinks.map((link) => <link key={link.href} {...link} />)}
        <style dangerouslySetInnerHTML={{ __html: uiCss + gatewayCss }} />
      </head>
      <body className="ui-root">
        {props.children}
        <script dangerouslySetInnerHTML={{ __html: passwordScript }} />
      </body>
    </html>
  );
}

export const renderPage = (page: ReactElement): string => `<!DOCTYPE html>${renderToStaticMarkup(page)}`;
