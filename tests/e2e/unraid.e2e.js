import { expect, test } from "@playwright/test";

const HA_URL = "http://ha.test";
const TOWER = "downstairs_cupboard_tower_";
const entity = (id, state, attributes = {}) => {
  const [domain, name] = id.split(".");
  return { entity_id: `${domain}.${TOWER}${name}`, state, attributes };
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript((url) => {
    sessionStorage.setItem("homeAssistant", JSON.stringify({ url, token: "test-token" }));
  }, HA_URL);
  await page.route(`${HA_URL}/api/history/period/**`, (route) => route.fulfill({ json: [] }));
});

test("shows the Unraid server from the bottom nav", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        entity("sensor.system_status", "online"),
        entity("sensor.unraid_version", "7.3.6"),
        entity("sensor.up_since", new Date(Date.now() - 3.5 * 86400_000).toISOString()),
        entity("sensor.array_state", "started"),
        entity("sensor.notifications_unread_alert", "4"),
        entity("sensor.cpu_usage", "12.4"),
        entity("sensor.disk_data_usage", "40.4", {
          used: "5.3 TB",
          total: "13.0 TB",
          status: "DISK_OK",
          temperature_celsius: 36,
        }),
        entity("switch.container_grafana", "on"),
        entity("switch.container_radarr", "off"),
      ],
    }),
  );
  await page.goto("/");
  const tab = page.getByRole("button", { name: "unraid" });
  await tab.click();

  await expect(page).toHaveURL(/\/unraid$/);
  await expect(tab).toHaveAttribute("aria-current", "page");
  const screen = page.locator("#screen-unraid");
  await expect(screen.locator(".mode")).toHaveText("Online");
  await expect(screen.locator(".desc")).toHaveText("Unraid 7.3.6 · Up 3 days");
  await expect(screen.locator(".zone").filter({ hasText: "Array" })).toContainText("Started");
  await expect(screen.locator(".pill-status.warn")).toHaveText("4 unread");
  await expect(screen.locator(".stat-tile").first().locator(".val")).toHaveText("12%");
  await expect(screen.getByRole("meter", { name: "Data storage used" })).toHaveAttribute(
    "aria-valuenow",
    "40",
  );
  await expect(screen.getByText("5.3 TB of 13.0 TB · 36°C")).toBeVisible();
  await expect(screen.locator(".service").filter({ hasText: "Grafana" })).toContainText("Running");
  await expect(screen.locator(".service").filter({ hasText: "Radarr" })).toContainText("Stopped");
  expect(await screen.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("clears old readings when the server goes offline", async ({ page }) => {
  let online = true;
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        entity("sensor.system_status", online ? "online" : "unavailable"),
        entity("sensor.cpu_usage", online ? "12.4" : "unavailable"),
      ],
    }),
  );
  await page.clock.install();
  await page.goto("/unraid");
  const cpu = page.locator("#screen-unraid .stat-tile .val").first();
  await expect(cpu).toHaveText("12%");

  online = false;
  await page.clock.fastForward(30_000);
  await expect(page.locator("#screen-unraid .mode")).toHaveText("Offline");
  await expect(cpu).toHaveText("—");
});
