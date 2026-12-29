// The guest's busy times, kept in their browser until the tab closes or they are an hour old.
import { z } from "zod";
import { Busy, HOUR, type Interval } from "../src/time";

const KEY = "slotkit-busy";
const Saved = z.object({ busy: Busy, at: z.number() });

/** False where the browser does not let the page store anything. */
export function saveGuestBusy(busy: Interval[]): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ busy, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function loadGuestBusy(): Interval[] | null {
  try {
    const { busy, at } = Saved.parse(JSON.parse(sessionStorage.getItem(KEY) ?? ""));
    return Date.now() - at < HOUR ? busy : null;
  } catch {
    return null;
  }
}

export const clearGuestBusy = () => sessionStorage.removeItem(KEY);
