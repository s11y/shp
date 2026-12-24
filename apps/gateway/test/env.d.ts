declare namespace Cloudflare {
  interface Env {
    BETTER_AUTH_SECRET: string;
    SETUP_TOKEN: string;
    IDENTITY_PRIVATE_KEY: string;
    IDENTITY_PUBLIC_KEY: string;
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
