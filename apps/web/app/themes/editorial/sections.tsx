import { mediaPath } from "../../storefront/media";
import { snsLabel } from "../../storefront/icons";
import { linkColorProps, textColorStyle } from "../page-vars";
import type { SectionComponents } from "../types";

export const editorialSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    const textStyle = textColorStyle(section.textColor);
    return (
      <>
        <p className="sk-ed-eyebrow" aria-hidden="true" style={textStyle}>
          PROFILE
        </p>
        <header className="sk-ed-profile">
          {src ? (
            <img className="sk-ed-avatar" src={src} alt={section.displayName} width={88} height={112} fetchPriority="high" />
          ) : (
            <div className="sk-ed-avatar sk-ed-avatar-placeholder" aria-hidden="true">
              {initial}
            </div>
          )}
          <h1 className="sk-ed-name" style={textStyle}>{section.displayName}</h1>
        </header>
        {section.bio ? <p className="sk-ed-bio" style={textStyle}>{section.bio}</p> : null}
      </>
    );
  },
  links({ section }) {
    if (section.items.length === 0) return null;
    return (
      <nav className="sk-ed-links" aria-label="リンク">
        {section.items.map((item, i) => (
          <a key={item.id} className="sk-ed-link" {...linkColorProps(item.color)} href={item.url} rel="noopener noreferrer" data-stat={`link:${item.id}`}>
            <span className="sk-ed-index" aria-hidden="true">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="sk-ed-label">{item.label}</span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </a>
        ))}
      </nav>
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
