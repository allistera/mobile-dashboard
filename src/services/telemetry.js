import * as Sentry from "@sentry/vue";

function safely(record) {
  try {
    record();
  } catch {
    // Observability must never interfere with dashboard controls.
  }
}

export function metricEndpoint(path) {
  const pathname = String(path).split("?")[0];
  if (pathname === "/api/states") return "/api/states";
  if (pathname.startsWith("/api/states/")) return "/api/states/:entity";
  if (pathname.startsWith("/api/services/")) {
    const [, , , domain = "unknown", service = "unknown"] = pathname.split("/");
    return `/api/services/${domain}/${service}`;
  }
  if (pathname.startsWith("/api/history/period")) return "/api/history/period";
  if (pathname.startsWith("/api/logbook/")) return "/api/logbook/:start";
  if (pathname.startsWith("/api/config/automation/config/")) {
    return "/api/config/automation/config/:id";
  }
  return pathname;
}

export function recordHomeAssistantRequest({ path, method, outcome, durationMs }) {
  const attributes = { endpoint: metricEndpoint(path), method, outcome };
  safely(() => {
    Sentry.metrics.count("home_assistant.request", 1, { attributes });
    Sentry.metrics.distribution("home_assistant.request.duration", durationMs, {
      unit: "millisecond",
      attributes,
    });
  });
}

export function recordHomeAssistantCommand({ command, outcome, durationMs }) {
  const attributes = { command, outcome };
  safely(() => {
    Sentry.metrics.count("home_assistant.command", 1, { attributes });
    if (durationMs != null) {
      Sentry.metrics.distribution("home_assistant.command.duration", durationMs, {
        unit: "millisecond",
        attributes,
      });
    }
  });
}

export function recordLiveConnection({ outcome, durationMs }) {
  safely(() => {
    Sentry.metrics.count("home_assistant.live.connection", 1, { attributes: { outcome } });
    Sentry.metrics.gauge("home_assistant.live.connected", outcome === "connected" ? 1 : 0);
    if (durationMs != null) {
      Sentry.metrics.distribution("home_assistant.live.connection.duration", durationMs, {
        unit: "millisecond",
        attributes: { outcome },
      });
    }
  });
}
