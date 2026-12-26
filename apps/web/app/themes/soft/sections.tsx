import { SnsIcon, snsLabel } from "../../storefront/icons";
import { mediaPath } from "../../storefront/media";
import { linkColorProps, textColorStyle } from "../page-vars";
import type { SectionComponents } from "../types";

export const softSections: SectionComponents = {
  profile({ section, avatarSrc }) {
    const src = avatarSrc !== undefined ? avatarSrc : section.avatarKey ? mediaPath(section.avatarKey) : null;
    const initial = Array.from(section.displayName)[0] ?? "";
    const textStyle = textColorStyle(section.textColor);
    return (
      <header className="sk-soft-profile">
        {src ? (
          <img className="sk-soft-avatar" src={src} alt={section.displayName} width={104} height={104} fetchPriority="high" />
        ) : (
          <div className="sk-soft-avatar sk-soft-avatar-placeholder" aria-hidden="true">
            {initial}
          </div>
        )}
        <h1 className="sk-soft-name" style={textStyle}>{section.displayName}</h1>
        {section.bio ? <p className="sk-soft-bio" style={textStyle}>{section.bio}</p> : null}
      </header>
    );
  },
  links({ section }) {
    if (section.items.length === 0) return null;
    return (
      <nav className="sk-soft-links" aria-label="リンク">
        {section.items.map((item) => (
          <a key={item.id} className="sk-soft-link" {...linkColorProps(item.color)} href={item.url} rel="noopener noreferrer" data-stat={`link:${item.id}`}>
            {item.label}
          </a>
        ))}
      </nav>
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
