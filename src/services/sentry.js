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
    // Tie each error to the same release used for source-map uploads.
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    // SDK v11 collects user info, cookies, headers and bodies by default; keep
    // the previous no-PII behaviour.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
    },
    attachStacktrace: true,
    integrations: [
      // Performance tracing: instruments page loads, route navigations, and
      // Web Vitals. Paired with tracesSampleRate below to actually emit spans.
      Sentry.browserTracingIntegration({ router }),
      // Log capture is quota-heavy; keep it to production. Since SDK v11 the
      // integration alone enables log capture.
      ...(isProd ? [Sentry.consoleLoggingIntegration()] : []),
    ],
    // Capture every trace. Volume is trivial for a single-user dashboard, and
    // sampling below 100% would leave traces near-invisible at this traffic.
    tracesSampleRate: 1,
  });
}
