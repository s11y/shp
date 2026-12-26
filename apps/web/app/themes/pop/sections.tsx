import { mediaPath } from "../../storefront/media";
import { SnsIcon, snsLabel } from "../../storefront/icons";
import { linkColorProps, textColorStyle } from "../page-vars";
import type { SectionComponents } from "../types";

export const popSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    const textStyle = textColorStyle(section.textColor);
    return (
      <header className="sk-pop-profile">
        {src ? (
          <img className="sk-pop-avatar" src={src} alt={section.displayName} width={96} height={96} fetchPriority="high" />
        ) : (
          <div className="sk-pop-avatar sk-pop-avatar-placeholder" aria-hidden="true">
            {initial}
          </div>
        )}
        <h1 className="sk-pop-name" style={textStyle}>{section.displayName}</h1>
        {section.bio ? <p className="sk-pop-bio" style={textStyle}>{section.bio}</p> : null}
      </header>
    );
  },
  links({ section }) {
    if (section.items.length === 0) return null;
    return (
      <nav className="sk-pop-links" aria-label="リンク">
        {section.items.map((item) => (
          <a key={item.id} className="sk-pop-link" {...linkColorProps(item.color)} href={item.url} rel="noopener noreferrer" data-stat={`link:${item.id}`}>
            <span className="sk-pop-label">{item.label}</span>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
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
