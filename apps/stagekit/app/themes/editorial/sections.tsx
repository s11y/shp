import { mediaPath } from "../../storefront/media";
import { snsLabel } from "../../storefront/icons";
import { BlockImg } from "../block-img";
import { BlockList } from "../block-list";
import { EmbedFrame } from "../embed-frame";
import { Faq } from "../faq";
import { FeedView } from "../feed";
import { Gallery } from "../gallery";
import { GroupView } from "../group";
import { LinkLabel } from "../link-label";
import { MapView } from "../map";
import { linkColorProps, textColorStyle } from "../page-vars";
import { SlideCarousel } from "../slide-carousel";
import { TextBlockView } from "../text-block";
import type { BlockComponents, SectionComponents } from "../types";

const editorialBlocks: BlockComponents = {
  link: ({ block }) => (
    <a className="sk-ed-link" data-layout={block.image?.layout} {...linkColorProps(block, "editorial")} href={block.url} rel="noopener noreferrer" data-stat={`link:${block.id}`}>
      {block.image ? <BlockImg id={block.id} image={block.image} className="sk-ed-link-image" /> : null}
      {/* The number is a CSS counter, so it counts links only. */}
      <span className="sk-ed-index" aria-hidden="true" />
      <LinkLabel block={block} className="sk-ed-label" />
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </a>
  ),
  group: ({ block }) => <GroupView block={block} heading={editorialBlocks.heading} link={editorialBlocks.link} />,
  heading: ({ block }) => <h2 className="sk-ed-heading">{block.text}</h2>,
  text: ({ block }) => <TextBlockView block={block} className="sk-ed-text" />,
  embed: ({ block }) => <EmbedFrame url={block.url} className="sk-ed-embed" />,
  slides: ({ block }) => <SlideCarousel block={block} className="sk-ed-slides" />,
  gallery: ({ block }) => <Gallery block={block} className="sk-ed-slides" />,
  faq: ({ block }) => <Faq block={block} className="sk-ed-faq" />,
  map: ({ block }) => <MapView block={block} className="sk-ed-map" />,
  feed: ({ block }) => <FeedView block={block} className="sk-ed-feed" />,
};

export const editorialSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    if (!src && !section.displayName && !section.bio) return null;
    const textStyle = textColorStyle(section.textColor);
    return (
      <>
        <p className="sk-ed-eyebrow" aria-hidden="true" style={textStyle}>
          PROFILE
        </p>
        {src || section.displayName ? (
          <header className="sk-ed-profile">
            {src ? (
              <img className="sk-ed-avatar" src={src} alt={section.displayName} width={88} height={112} fetchPriority="high" />
            ) : initial && !section.cover ? (
              <div className="sk-ed-avatar sk-ed-avatar-placeholder" aria-hidden="true">
                {initial}
              </div>
            ) : null}
            {section.displayName ? <h1 className="sk-ed-name" style={textStyle}>{section.displayName}</h1> : null}
          </header>
        ) : null}
        {section.bio ? <p className="sk-ed-bio" style={textStyle}>{section.bio}</p> : null}
      </>
    );
  },
  blocks({ section }) {
    if (section.blocks.length === 0) return null;
    return (
      <div className="sk-ed-blocks">
        <BlockList blocks={section.blocks} components={editorialBlocks} />
      </div>
    );
  },
  sns({ section }) {
    if (section.accounts.length === 0) return null;
    return (
      <ul className="sk-ed-sns" aria-label="SNS">
        {section.accounts.map((account) => (
          <li key={`${account.platform}:${account.url}`}>
            <a className="sk-ed-sns-link" href={account.url} rel="noopener noreferrer" data-stat={`sns:${account.platform}`}>
              {snsLabel(account.platform)}
            </a>
          </li>
        ))}
      </ul>
    );
  },
};
