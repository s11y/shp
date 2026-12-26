import { defineConfig } from "vitest/config";

// The admin screens in a DOM, without workerd. Server behavior is tested in vitest.config.ts.
export default defineConfig({
  test: {
    include: ["test/dom/**/*.test.tsx"],
    environment: "happy-dom",
    // The themes link to web fonts and embed other sites; a test must not go to the network for them.
    environmentOptions: { happyDOM: { settings: { disableCSSFileLoading: true, disableIframePageLoading: true, handleDisabledFileLoadingAsSuccess: true } } },
  },
});
