import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const metrics = vi.hoisted(() => ({
  count: vi.fn(),
  distribution: vi.fn(),
  gauge: vi.fn(),
}));

vi.mock("@sentry/vue", () => ({ metrics }));

import {
  metricEndpoint,
  recordHomeAssistantCommand,
  recordHomeAssistantRequest,
  recordLiveConnection,
} from "./telemetry.js";

describe("Sentry operational metrics", () => {
  beforeEach(() => vi.clearAllMocks());

  it("removes entity and automation identifiers from endpoint attributes", () => {
    expect(metricEndpoint("/api/states/light.private_room")).toBe("/api/states/:entity");
    expect(metricEndpoint("/api/config/automation/config/private-id")).toBe(
      "/api/config/automation/config/:id",
    );
    expect(metricEndpoint("/api/history/period/2026-01-01?filter_entity_id=x")).toBe(
      "/api/history/period",
    );
    expect(metricEndpoint("/api/logbook/2026-01-01T00:00:00Z")).toBe("/api/logbook/:start");
  });

  it("records request counts and latency with bounded attributes", () => {
    recordHomeAssistantRequest({
      path: "/api/services/light/turn_on",
      method: "POST",
      outcome: "succeeded",
      durationMs: 42,
    });

    const attributes = {
      endpoint: "/api/services/light/turn_on",
      method: "POST",
      outcome: "succeeded",
    };
    expect(metrics.count).toHaveBeenCalledWith("home_assistant.request", 1, { attributes });
    expect(metrics.distribution).toHaveBeenCalledWith("home_assistant.request.duration", 42, {
      unit: "millisecond",
      attributes,
    });
  });

  it("records command outcomes and live connection health", () => {
    recordHomeAssistantCommand({
      command: "light.turn_on",
      outcome: "failed",
      durationMs: 18,
    });
    recordLiveConnection({ outcome: "connected", durationMs: 75 });

    expect(metrics.count).toHaveBeenCalledWith("home_assistant.command", 1, {
      attributes: { command: "light.turn_on", outcome: "failed" },
    });
    expect(metrics.gauge).toHaveBeenCalledWith("home_assistant.live.connected", 1);
    expect(metrics.distribution).toHaveBeenCalledWith(
      "home_assistant.live.connection.duration",
      75,
      { unit: "millisecond", attributes: { outcome: "connected" } },
    );
  });
});
