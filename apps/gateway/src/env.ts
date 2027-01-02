export type GatewayEnv = {
  DB: D1Database;
  /** The gateway's own host (`gateway.<domain>`): serves /_gateway/* before any app is installed. */
  GATEWAY_HOST?: string;
  /** A former host of the gateway. Requests to it are sent to `GATEWAY_HOST`. */
  GATEWAY_OLD_HOST?: string;
  BETTER_AUTH_SECRET: string;
  /** Required for /_gateway/setup. Unset or empty refuses every setup attempt. */
  SETUP_TOKEN?: string;
  /** An OAuth client for sign-in with Google. Either one missing turns it off. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Ed25519 private JWK as a JSON string. Signs the x-shp-identity token. */
  IDENTITY_PRIVATE_KEY: string;
} & Record<string, unknown>;

/** `appId` is the app whose host the request came to, or null on the gateway's own host. */
export type RouteEnv = { Bindings: GatewayEnv; Variables: { appId: string | null } };
