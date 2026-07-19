import * as Sentry from "@sentry/vue";

// DSNs are not secret, but reading from the environment lets each deployment
// target its own Sentry project. Falls back to the shared project so the app
// still reports out of the box when VITE_SENTRY_DSN is unset.
export const SENTRY_DSN =
  import.meta.env.VITE_SENTRY_DSN ??
  "https://506a1da43099948d399abbf4e4369fb4@o4510748410576896.ingest.de.sentry.io/4511757864337488";

/** Start browser observability before the Vue app mounts. */
export function initSentry(app, router) {
  const isProd = import.meta.env.PROD;

  return Sentry.init({
    app,
    dsn: SENTRY_DSN,
    // Distinguish prod from local errors in the Sentry UI ("production" vs
    // "development"); MODE needs no build plumbing.
    environment: import.meta.env.MODE,
    // Tie each error to a deploy. The commit SHA is injected from Vercel's
    // VERCEL_GIT_COMMIT_SHA at build time (see vite.config.js). Omit when unset
    // so Sentry doesn't record an empty release.
    release: import.meta.env.VITE_COMMIT_SHA || undefined,
    // Session replay and log capture are quota-heavy; keep them to production.
    enableLogs: isProd,
    // Metrics aggregation (on by default; set explicitly to make intent clear).
    enableMetrics: true,
    integrations: [
      // Performance tracing: instruments page loads, route navigations, and
      // Web Vitals. Paired with tracesSampleRate below to actually emit spans.
      Sentry.browserTracingIntegration({ router }),
      ...(isProd ? [Sentry.replayIntegration()] : []),
      Sentry.consoleLoggingIntegration(),
    ],
    replaysOnErrorSampleRate: 1,
    // Replay is quota-heavy — sample lightly in production, off locally.
    replaysSessionSampleRate: isProd ? 0.1 : 0,
    // Capture every trace. Volume is trivial for a single-user dashboard, and
    // sampling below 100% would leave traces near-invisible at this traffic.
    tracesSampleRate: 1,
  });
}
