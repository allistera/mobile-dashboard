import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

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

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("in production, enables replay + logs + full tracing with light replay sampling", () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("MODE", "production");
    const app = {};
    const router = {};
    const client = {};
    sentry.init.mockReturnValue(client);

    expect(initSentry(app, router)).toBe(client);
    expect(sentry.init).toHaveBeenCalledWith({
      app,
      dsn: SENTRY_DSN,
      environment: "production",
      release: undefined,
      sendDefaultPii: false,
      attachStacktrace: true,
      enableLogs: true,
      enableMetrics: true,
      integrations: ["browser-tracing", "replay", "console-logging"],
      replaysOnErrorSampleRate: 1,
      replaysSessionSampleRate: 0.1,
      tracesSampleRate: 1,
    });
    expect(sentry.browserTracingIntegration).toHaveBeenCalledWith({ router });
    expect(sentry.replayIntegration).toHaveBeenCalledWith();
    expect(sentry.consoleLoggingIntegration).toHaveBeenCalledWith();
  });

  it("outside production, keeps full trace sampling and omits replay + logs", () => {
    vi.stubEnv("PROD", false);
    vi.stubEnv("MODE", "development");
    const app = {};
    const router = {};
    const client = {};
    sentry.init.mockReturnValue(client);

    expect(initSentry(app, router)).toBe(client);
    expect(sentry.init).toHaveBeenCalledWith({
      app,
      dsn: SENTRY_DSN,
      environment: "development",
      release: undefined,
      sendDefaultPii: false,
      attachStacktrace: true,
      enableLogs: false,
      enableMetrics: true,
      integrations: ["browser-tracing", "console-logging"],
      replaysOnErrorSampleRate: 1,
      replaysSessionSampleRate: 0,
      tracesSampleRate: 1,
    });
    expect(sentry.replayIntegration).not.toHaveBeenCalled();
    expect(sentry.browserTracingIntegration).toHaveBeenCalledWith({ router });
    expect(sentry.consoleLoggingIntegration).toHaveBeenCalledWith();
  });

  it("tags the release with the injected commit SHA when present", () => {
    vi.stubEnv("VITE_SENTRY_RELEASE", "abc1234");
    initSentry({}, {});
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ release: "abc1234" }));
  });
});
