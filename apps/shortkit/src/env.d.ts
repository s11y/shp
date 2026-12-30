declare module "react-router" {
  interface AppLoadContext {
    env: Env;
    ctx: ExecutionContext;
  }
}

declare global {
  interface Env {
    // JSON array of the gateway's Ed25519 public JWKs (a var, not a secret).
    SHP_IDENTITY_PUBLIC_KEYS: string;
  }
}

export {};
