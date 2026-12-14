import { expect, test } from "@playwright/test";

test("room temperature follows pushes and catches up after a dropped socket", async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "homeAssistant",
      JSON.stringify({ url: "http://ha.test", token: "test" }),
    );
  });
  const entity_id = "sensor.livingroom_temperature_temperature";
  let temperature = "20";
  await page.route("http://ha.test/api/states", (route) =>
    route.fulfill({ json: [{ entity_id, state: temperature, attributes: {} }] }),
  );
  let live;
  await page.routeWebSocket(/ha\.test/, (ws) => {
    ws.send(JSON.stringify({ type: "auth_required" }));
    ws.onMessage((raw) => {
      const message = JSON.parse(raw);
      if (message.type === "auth") ws.send(JSON.stringify({ type: "auth_ok" }));
      if (message.type === "subscribe_events") {
        ws.send(JSON.stringify({ type: "result", id: message.id, success: true }));
        live = ws;
      }
    });
  });

  await page.goto("/rooms/living-room");
  const readout = page.locator(".dial .face .val");
  await expect(readout).toHaveText("20°");
  await expect.poll(() => Boolean(live)).toBe(true);
  live.send(
    JSON.stringify({
      type: "event",
      event: {
        event_type: "state_changed",
        data: { entity_id, new_state: { entity_id, state: "21" } },
      },
    }),
  );
  await expect(readout).toHaveText("21°");
  temperature = "22";
  await live.close();
  await expect(readout).toHaveText("22°");
});
