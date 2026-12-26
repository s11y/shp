import { mediaPath } from "../../storefront/media";
import { SnsIcon, snsLabel } from "../../storefront/icons";
import { BlockImg } from "../block-img";
import { BlockList } from "../block-list";
import { EmbedFrame } from "../embed-frame";
import { linkColorProps, textColorStyle } from "../page-vars";
import { SlideCarousel } from "../slide-carousel";
import type { BlockComponents, SectionComponents } from "../types";

const popBlocks: BlockComponents = {
  link: ({ block }) => (
    <a className="sk-pop-link" data-layout={block.image?.layout} {...linkColorProps(block, "pop")} href={block.url} rel="noopener noreferrer" data-stat={`link:${block.id}`}>
      {block.image ? <BlockImg id={block.id} image={block.image} className="sk-pop-link-image" /> : null}
      <span className="sk-pop-label">{block.label}</span>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </a>
  ),
  heading: ({ block }) => <h2 className="sk-pop-heading">{block.text}</h2>,
  text: ({ block }) => <p className="sk-pop-text">{block.text}</p>,
  embed: ({ block }) => <EmbedFrame url={block.url} className="sk-pop-embed" />,
  slides: ({ block }) => <SlideCarousel block={block} className="sk-pop-slides" />,
};

export const popSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    if (!src && !section.displayName && !section.bio) return null;
    const textStyle = textColorStyle(section.textColor);
    return (
      <header className="sk-pop-profile">
        {src ? (
          <img className="sk-pop-avatar" src={src} alt={section.displayName} width={96} height={96} fetchPriority="high" />
        ) : initial ? (
          <div className="sk-pop-avatar sk-pop-avatar-placeholder" aria-hidden="true">
            {initial}
          </div>
        ) : null}
        {section.displayName ? <h1 className="sk-pop-name" style={textStyle}>{section.displayName}</h1> : null}
        {section.bio ? <p className="sk-pop-bio" style={textStyle}>{section.bio}</p> : null}
      </header>
    );
  },
  blocks({ section }) {
    if (section.blocks.length === 0) return null;
    return (
      <div className="sk-pop-blocks">
        <BlockList blocks={section.blocks} components={popBlocks} />
      </div>
    );
  },
  sns({ section }) {
    if (section.accounts.length === 0) return null;
    return (
      <ul className="sk-pop-sns" aria-label="SNS">
        {section.accounts.map((account) => (
          <li key={`${account.platform}:${account.url}`}>
            <a className="sk-pop-sns-link" href={account.url} aria-label={snsLabel(account.platform)} rel="noopener noreferrer" data-stat={`sns:${account.platform}`}>
              <SnsIcon platform={account.platform} />
            </a>
          </li>
        ))}
      </ul>
    );
  },
};
