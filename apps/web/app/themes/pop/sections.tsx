import { stackSections } from "../stack";

export const popSections = stackSections("pop", {
  avatarSize: 96,
  linkTrailing: (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  ),
});
