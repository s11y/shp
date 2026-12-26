import { SnsIcon, snsLabel } from "../../storefront/icons";
import { mediaPath } from "../../storefront/media";
import { BlockImg } from "../block-img";
import { BlockList } from "../block-list";
import { EmbedFrame } from "../embed-frame";
import { linkColorProps, textColorStyle } from "../page-vars";
import { SlideCarousel } from "../slide-carousel";
import type { BlockComponents, SectionComponents } from "../types";

const softBlocks: BlockComponents = {
  link: ({ block }) => (
    <a className="sk-soft-link" data-layout={block.image?.layout} {...linkColorProps(block, "soft")} href={block.url} rel="noopener noreferrer" data-stat={`link:${block.id}`}>
      {block.image ? <BlockImg id={block.id} image={block.image} className="sk-soft-link-image" /> : null}
      <span className="sk-soft-label">{block.label}</span>
    </a>
  ),
  heading: ({ block }) => <h2 className="sk-soft-heading">{block.text}</h2>,
  text: ({ block }) => <p className="sk-soft-text">{block.text}</p>,
  embed: ({ block }) => <EmbedFrame url={block.url} className="sk-soft-embed" />,
  slides: ({ block }) => <SlideCarousel block={block} className="sk-soft-slides" />,
};

export const softSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    if (!src && !section.displayName && !section.bio) return null;
    const textStyle = textColorStyle(section.textColor);
    return (
      <header className="sk-soft-profile">
        {src ? (
          <img className="sk-soft-avatar" src={src} alt={section.displayName} width={104} height={104} fetchPriority="high" />
        ) : initial ? (
          <div className="sk-soft-avatar sk-soft-avatar-placeholder" aria-hidden="true">
            {initial}
          </div>
        ) : null}
        {section.displayName ? <h1 className="sk-soft-name" style={textStyle}>{section.displayName}</h1> : null}
        {section.bio ? <p className="sk-soft-bio" style={textStyle}>{section.bio}</p> : null}
      </header>
    );
  },
  blocks({ section }) {
    if (section.blocks.length === 0) return null;
    return (
      <div className="sk-soft-blocks">
        <BlockList blocks={section.blocks} components={softBlocks} />
      </div>
    );
  },
  sns({ section }) {
    if (section.accounts.length === 0) return null;
    return (
      <ul className="sk-soft-sns" aria-label="SNS">
        {section.accounts.map((account) => (
          <li key={`${account.platform}:${account.url}`}>
            <a className="sk-soft-sns-link" href={account.url} aria-label={snsLabel(account.platform)} rel="noopener noreferrer" data-stat={`sns:${account.platform}`}>
              <SnsIcon platform={account.platform} />
            </a>
          </li>
        ))}
      </ul>
    );
  },
};
