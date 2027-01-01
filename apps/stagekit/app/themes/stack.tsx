import type { ReactNode } from "react";
import type { ThemeKey } from "../../src/domain/theme";
import { SnsIcon, snsLabel } from "../storefront/icons";
import { mediaPath } from "../storefront/media";
import { BlockImg } from "./block-img";
import { BlockList } from "./block-list";
import { EmbedFrame } from "./embed-frame";
import { Faq } from "./faq";
import { FeedView } from "./feed";
import { Gallery } from "./gallery";
import { GroupView } from "./group";
import { LinkLabel } from "./link-label";
import { MapView } from "./map";
import { linkColorProps, textColorStyle } from "./page-vars";
import { SlideCarousel } from "./slide-carousel";
import { TextBlockView } from "./text-block";
import type { BlockComponents, PageProps, SectionComponents } from "./types";

// The markup of a theme whose page is one centered column: the avatar over the name and bio, the blocks,
// then the SNS icons. The theme's CSS styles the `sk-<key>-*` classes, which is all that sets it apart.

export function stackPage(key: ThemeKey) {
  return function StackPage({ embedded, rootProps, children }: PageProps) {
    return (
      <div className={embedded ? `sk-${key} sk-embedded` : `sk-${key}`} {...rootProps}>
        <main className={`sk-${key}-main`}>{children}</main>
      </div>
    );
  };
}

// `linkTrailing` is drawn after each link's label.
export function stackSections(key: ThemeKey, { avatarSize, linkTrailing }: { avatarSize: number; linkTrailing?: ReactNode }): SectionComponents {
  const name = (part: string) => `sk-${key}-${part}`;
  const blocks: BlockComponents = {
    link: ({ block }) => (
      <a className={name("link")} data-layout={block.image?.layout} {...linkColorProps(block, key)} href={block.url} rel="noopener noreferrer" data-stat={`link:${block.id}`}>
        {block.image ? <BlockImg id={block.id} image={block.image} className={name("link-image")} /> : null}
        <LinkLabel block={block} className={name("label")} />
        {linkTrailing}
      </a>
    ),
    group: ({ block }) => <GroupView block={block} heading={blocks.heading} link={blocks.link} />,
    heading: ({ block }) => <h2 className={name("heading")}>{block.text}</h2>,
    text: ({ block }) => <TextBlockView block={block} className={name("text")} />,
    embed: ({ block }) => <EmbedFrame url={block.url} className={name("embed")} />,
    slides: ({ block }) => <SlideCarousel block={block} className={name("slides")} />,
    gallery: ({ block }) => <Gallery block={block} className={name("slides")} />,
    faq: ({ block }) => <Faq block={block} className={name("faq")} />,
    map: ({ block }) => <MapView block={block} className={name("map")} />,
    feed: ({ block }) => <FeedView block={block} className={name("feed")} />,
  };

  return {
    profile({ section, avatarSrc }) {
      const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
      const initial = Array.from(section.displayName)[0] ?? "";
      if (!src && !section.displayName && !section.bio) return null;
      const textStyle = textColorStyle(section.textColor);
      return (
        <header className={name("profile")}>
          {src ? (
            <img className={name("avatar")} src={src} alt={section.displayName} width={avatarSize} height={avatarSize} fetchPriority="high" />
          ) : initial && !section.cover ? (
            <div className={`${name("avatar")} ${name("avatar-placeholder")}`} aria-hidden="true">
              {initial}
            </div>
          ) : null}
          {section.displayName ? <h1 className={name("name")} style={textStyle}>{section.displayName}</h1> : null}
          {section.bio ? <p className={name("bio")} style={textStyle}>{section.bio}</p> : null}
        </header>
      );
    },
    blocks({ section }) {
      if (section.blocks.length === 0) return null;
      return (
        <div className={name("blocks")}>
          <BlockList blocks={section.blocks} components={blocks} />
        </div>
      );
    },
    sns({ section }) {
      if (section.accounts.length === 0) return null;
      return (
        <ul className={name("sns")} aria-label="SNS">
          {section.accounts.map((account) => (
            <li key={`${account.platform}:${account.url}`}>
              <a className={name("sns-link")} href={account.url} aria-label={snsLabel(account.platform)} rel="noopener noreferrer" data-stat={`sns:${account.platform}`}>
                <SnsIcon platform={account.platform} />
              </a>
            </li>
          ))}
        </ul>
      );
    },
  };
}
