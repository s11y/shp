export const HOUR_MS = 3_600_000;

export const epochHour = (ms: number) => Math.floor(ms / HOUR_MS);
