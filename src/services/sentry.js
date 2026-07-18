import * as Sentry from "@sentry/vue";

export const SENTRY_DSN =
  "https://506a1da43099948d399abbf4e4369fb4@o4510748410576896.ingest.de.sentry.io/4511757864337488";

/** Start browser observability before the Vue app mounts. */
export function initSentry(app, router) {
  return Sentry.init({
    app,
    dsn: SENTRY_DSN,
    enableLogs: true,
    enableMetrics: true,
    integrations: [
      Sentry.browserTracingIntegration({ router }),
      Sentry.replayIntegration(),
      Sentry.consoleLoggingIntegration(),
    ],
    replaysOnErrorSampleRate: 1,
    replaysSessionSampleRate: 1,
    tracesSampleRate: 1,
  });
}
