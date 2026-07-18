import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const sentry = vi.hoisted(() => ({
  browserTracingIntegration: vi.fn(() => "browser-tracing"),
  consoleLoggingIntegration: vi.fn(() => "console-logging"),
  init: vi.fn(),
  replayIntegration: vi.fn(() => "replay"),
}));

vi.mock("@sentry/vue", () => sentry);

import { SENTRY_DSN, initSentry } from "./sentry.js";

describe("initSentry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enables Vue errors, tracing, logs, metrics, and replay", () => {
    const app = {};
    const router = {};
    const client = {};
    sentry.init.mockReturnValue(client);

    expect(initSentry(app, router)).toBe(client);
    expect(sentry.init).toHaveBeenCalledWith({
      app,
      dsn: SENTRY_DSN,
      enableLogs: true,
      enableMetrics: true,
      integrations: ["browser-tracing", "replay", "console-logging"],
      replaysOnErrorSampleRate: 1,
      replaysSessionSampleRate: 1,
      tracesSampleRate: 1,
    });
    expect(sentry.browserTracingIntegration).toHaveBeenCalledWith({ router });
    expect(sentry.replayIntegration).toHaveBeenCalledWith();
    expect(sentry.consoleLoggingIntegration).toHaveBeenCalledWith();
  });
});
