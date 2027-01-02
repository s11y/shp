import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { appHosts } from "./db/schema.ts";

/** Where an app's admin and sign-in are. Custom domains first, then subdomains; hostname breaks ties so the choice is stable. */
export async function mainHost(db: D1Database, appId: string): Promise<string | null> {
  const row = await drizzle(db)
    .select({ hostname: appHosts.hostname })
    .from(appHosts)
    .where(and(eq(appHosts.appId, appId), eq(appHosts.publicOnly, false)))
    .orderBy(asc(appHosts.kind), asc(appHosts.hostname))
    .get();
  return row?.hostname ?? null;
}
