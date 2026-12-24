import type { SnsPlatform } from "../../src/domain/section";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const ICONS: Record<SnsPlatform, { label: string; body: React.ReactNode; filled?: boolean }> = {
  x: {
    label: "X",
    filled: true,
    body: (
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    ),
  },
  instagram: {
    label: "Instagram",
    body: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" />
      </>
    ),
  },
  youtube: {
    label: "YouTube",
    body: (
      <>
        <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z" />
        <path d="m9.75 15.02 5.75-3.27-5.75-3.27z" />
      </>
    ),
  },
  tiktok: {
    label: "TikTok",
    body: <path d="M9 12a4 4 0 1 0 4 4V3a5 5 0 0 0 5 5" />,
  },
  threads: {
    label: "Threads",
    body: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
      </>
    ),
  },
  line: {
    label: "LINE",
    body: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />,
  },
};

export function snsLabel(platform: SnsPlatform): string {
  return ICONS[platform].label;
}

export function SnsIcon({ platform }: { platform: SnsPlatform }) {
  const icon = ICONS[platform];
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      focusable="false"
      {...(icon.filled ? { fill: "currentColor" } : stroke)}
    >
      {icon.body}
    </svg>
  );
}
