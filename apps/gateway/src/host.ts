import type { GatewayEnv } from "./env.ts";

/** The request's host, lower-cased, without a port. */
export function hostOf(request: Request): string {
  const host = (request.headers.get("host") ?? new URL(request.url).host).toLowerCase();
  return host.replace(/:\d+$/, "");
}

export const isGatewayHost = (env: GatewayEnv, request: Request): boolean =>
  !!env.GATEWAY_HOST && hostOf(request) === env.GATEWAY_HOST.toLowerCase();
