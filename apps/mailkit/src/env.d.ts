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
    // A secret: a Resend API key with full access. Nothing is sent without it.
    RESEND_API_KEY?: string;
    // Local dev only: where dev/resend.ts listens.
    RESEND_API_URL?: string;
  }
}

export {};
