import { expect, test } from "@playwright/test";

const HA_URL = "http://ha.test";

async function connect(page, states) {
  await page.addInitScript((url) => {
    sessionStorage.setItem("homeAssistant", JSON.stringify({ url, token: "test" }));
  }, HA_URL);
  await page.route(`${HA_URL}/api/states`, (route) => route.fulfill({ json: states }));
  const commands = [];
  await page.route(`${HA_URL}/api/services/**`, async (route) => {
    commands.push(route.request().postDataJSON());
    await route.fulfill({ json: [] });
  });
  return commands;
}

/* A finger press on `target` at (x, y) within it, ended by `finish`. */
const touch = (target, { x, y }, finish) =>
  target.evaluate(
    (el, { x, y, finish }) => {
      const box = el.getBoundingClientRect();
      const at = { clientX: box.left + box.width * x, clientY: box.top + box.height * y };
      const hit = document.elementFromPoint(at.clientX, at.clientY);
      const options = { ...at, bubbles: true, pointerId: 1, pointerType: "touch", button: 0 };
      // no real pointer is down, so there is nothing to capture
      Element.prototype.setPointerCapture = () => {};
      hit.dispatchEvent(new PointerEvent("pointerdown", options));
      hit.dispatchEvent(new PointerEvent(finish, options));
    },
    { x, y, finish },
  );

test("shows nothing made up while Home Assistant is not connected", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".climate-hero .temp")).toHaveText("—");
  await expect(page.locator(".climate-hero .label, .thermo-dial")).toHaveCount(0);
  await expect(page.locator(".stat-tile .val")).toHaveText(["—", "—", "—", "—"]);
  await expect(page.locator(".media-opener .t")).toHaveText("Nothing playing");

  await page.goto("/security");
  await expect(page.locator(".armed-hero .eyebrow2")).toHaveText("STATUS UNKNOWN");
  await expect(page.locator(".armed-hero .desc")).toHaveText("6 zones · 0 cameras live");
  await expect(page.locator(".armed-hero .pulse")).toHaveCount(0);
  await expect(page.locator(".armseg .opt.active")).toHaveCount(0);
  await expect(page.locator(".zone .pill-status").first()).toHaveText("Unknown");
  await expect(page.locator(".timeline")).toHaveText("No activity to show");

  await page.goto("/rooms");
  await expect(page.locator("#screen-rooms .subtle")).toContainText("0 active");
  await page.goto("/rooms/bathroom"); // no light or sensor wired
  await expect(page.getByRole("button", { name: "All off" })).toBeVisible();
  await expect(page.locator(".dial, .climate-card")).toHaveCount(0);
});

test("a brightness drag the browser takes over sends nothing", async ({ page }) => {
  const commands = await connect(page, [
    { entity_id: "light.living_room_living_room", state: "on", attributes: { brightness: 128 } },
  ]);
  await page.goto("/");
  const slider = page.getByRole("slider", { name: "Living Room brightness" });
  await expect(slider).toHaveAttribute("aria-valuenow", "50");
  await slider.scrollIntoViewIfNeeded();
  await touch(slider, { x: 0.9, y: 0.5 }, "pointercancel");
  await expect(slider).toHaveAttribute("aria-valuenow", "50");
  expect(commands).toEqual([]);

  await touch(slider, { x: 0.9, y: 0.5 }, "pointerup");
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0].brightness_pct).toBeGreaterThan(80);
});

test("only the ring of a room's dial changes its light", async ({ page }) => {
  const commands = await connect(page, [
    { entity_id: "light.kitchen_kitchen_light", state: "on", attributes: { brightness: 128 } },
    { entity_id: "sensor.kitchen_temperature_temperature", state: "21", attributes: {} },
  ]);
  await page.goto("/rooms/kitchen");
  const dial = page.locator(".dial");
  await expect(dial.locator(".val")).toHaveText("21°");
  await touch(dial, { x: 0.5, y: 0.5 }, "pointerup");
  await page.waitForTimeout(300); // long enough for a wrong request to land
  expect(commands).toEqual([]);

  await touch(dial, { x: 0.5, y: 0.05 }, "pointerup"); // top of the ring
  await expect.poll(() => commands.length).toBe(1);
  expect(commands[0].entity_id).toBe("light.kitchen_kitchen_light");
});

test("skip buttons on the home media row control the player", async ({ page }) => {
  const commands = await connect(page, []);
  const services = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/services/")) services.push(request.url().split("/").at(-1));
  });
  await page.goto("/");
  const row = page.locator(".media-ctrls");
  await row.getByRole("button", { name: "Next track" }).click();
  await row.getByRole("button", { name: "Previous track" }).click();
  await expect.poll(() => services).toEqual(["media_next_track", "media_previous_track"]);
  expect(commands[0]).toEqual({ entity_id: "media_player.living_room_apple_tv" });
});

test("settings shows the Home Assistant user's name", async ({ page }) => {
  await connect(page, []);
  await page.routeWebSocket(/ha\.test/, (ws) => {
    ws.send(JSON.stringify({ type: "auth_required" }));
    ws.onMessage((raw) => {
      const { type, id } = JSON.parse(raw);
      if (type === "auth") return ws.send(JSON.stringify({ type: "auth_ok" }));
      const result = type === "auth/current_user" ? { id: "1", name: "Test User" } : null;
      ws.send(JSON.stringify({ id, type: "result", success: true, result }));
    });
  });
  await page.goto("/profile");
  await expect(page.locator(".profile-head .nm")).toHaveText("Test User");
});

test("a room's player that is off can be turned on", async ({ page }) => {
  const commands = await connect(page, [
    {
      entity_id: "media_player.living_room_apple_tv",
      state: "off",
      attributes: { friendly_name: "Apple TV", supported_features: 384 },
    },
  ]);
  await page.goto("/rooms/living-room");
  await expect(page.locator(".room-media .s")).toHaveText("Apple TV");
  await page.getByRole("button", { name: "Open media player" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Open full screen player" }).click();
  await dialog.getByRole("button", { name: "Actions" }).click();
  await dialog.getByRole("button", { name: "Turn on" }).click();
  await expect.poll(() => commands).toEqual([{ entity_id: "media_player.living_room_apple_tv" }]);
});

test("automations are grouped by category with one registry request", async ({ page }) => {
  await connect(page, [
    { entity_id: "automation.a", state: "on", attributes: { friendly_name: "Hall light" } },
    { entity_id: "automation.b", state: "on", attributes: { friendly_name: "From YAML" } },
  ]);
  const requests = [];
  await page.routeWebSocket(/ha\.test/, (ws) => {
    ws.send(JSON.stringify({ type: "auth_required" }));
    ws.onMessage((raw) => {
      const { type, id, ...rest } = JSON.parse(raw);
      if (type === "auth") return ws.send(JSON.stringify({ type: "auth_ok" }));
      const results = {
        "config/category_registry/list": [{ category_id: "c1", name: "Lighting" }],
        // an automation without a registry entry doesn't lose the others theirs
        "config/entity_registry/get_entries": {
          "automation.a": { entity_id: "automation.a", categories: { automation: "c1" } },
          "automation.b": null,
        },
      };
      if (type.startsWith("config/entity_registry/")) requests.push({ type, ...rest });
      ws.send(JSON.stringify({ id, type: "result", success: true, result: results[type] ?? null }));
    });
  });
  await page.goto("/automations");
  await expect(page.getByText("Lighting", { exact: true })).toBeVisible();
  await expect(page.getByText("Other", { exact: true })).toBeVisible();
  expect(requests).toEqual([
    { type: "config/entity_registry/get_entries", entity_ids: ["automation.b", "automation.a"] },
  ]);
});
