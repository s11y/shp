import { z } from "zod";
import { matchesAny } from "./paths.ts";

const APP_ID = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const BINDING = /^[A-Z][A-Z0-9_]*$/;

/** Reserved because `gateway.<domain>` is the gateway's own host. */
export const RESERVED_APP_IDS = ["gateway"] as const;

export const AppId = z
  .string()
  .regex(APP_ID)
  .refine((id) => !(RESERVED_APP_IDS as readonly string[]).includes(id), "reserved app id")
  .brand<"AppId">();
export type AppId = z.infer<typeof AppId>;

const Binding = z.string().regex(BINDING);
const PathGlob = z.string().startsWith("/");
const PathString = z.string().startsWith("/");

export const AppManifest = z
  .strictObject({
    id: AppId,
    name: z.string().min(1),
    resources: z.strictObject({
      d1: z.array(Binding).optional(),
      r2: z.array(Binding).optional(),
      kv: z.array(Binding).optional(),
    }),
    protected: z.array(PathGlob),
    /** Where the gateway dashboard sends an operator to open the app's admin. Must be a protected path. */
    admin: PathString.optional(),
    access: z.enum(["admins", "members"]).default("admins"),
    /**
     * The app keeps people with `space: "own"` in the identity to their own data, and deletes it at `SPACE_PATH`. Without it the gateway lets none of them in.
     * No default: the gateway refuses a manifest with a key it does not know, so an app that leaves it out runs behind older ones.
     */
    spaces: z.boolean().optional(),
    secrets: z.array(Binding).optional(),
  })
  .refine((m) => m.admin === undefined || matchesAny(m.admin, m.protected), {
    path: ["admin"],
    message: "admin must match one of the protected globs",
  });

export type AppManifest = z.infer<typeof AppManifest>;
export type AppManifestInput = z.input<typeof AppManifest>;

export function parseManifest(input: unknown): AppManifest {
  return AppManifest.parse(input);
}

export function defineApp(manifest: AppManifestInput): AppManifest {
  return parseManifest(manifest);
}

export const workerName = (id: AppId): string => `shp-${id}`;

/** The gateway's service binding name for an app: `stagekit` → `APP_STAGEKIT`. */
export const bindingName = (id: string): string => `APP_${id.toUpperCase().replaceAll("-", "_")}`;

export const resourceName = (id: AppId, binding: string): string =>
  `shp-${id}--${binding.toLowerCase()}`;
