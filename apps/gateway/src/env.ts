export type GatewayEnv = {
  DB: D1Database;
  /** The gateway's own host (`gateway.<domain>`): serves /_gateway/* before any app is installed. */
  GATEWAY_HOST?: string;
  BETTER_AUTH_SECRET: string;
  /** Required for /_gateway/setup. Unset or empty refuses every setup attempt. */
  SETUP_TOKEN?: string;
  /** Ed25519 private JWK as a JSON string. Signs the x-shp-identity token. */
  IDENTITY_PRIVATE_KEY: string;
} & Record<string, unknown>;

/** `tabTitle` names the browser tab of a gateway page after the host it is opened on. */
export type RouteEnv = { Bindings: GatewayEnv; Variables: { tabTitle: string } };
