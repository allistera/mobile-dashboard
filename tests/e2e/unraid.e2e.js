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
        entity("sensor.cpu_usage", "12.4"),
        entity("sensor.disk_data_usage", "40.4", {
          used: "5.3 TB",
          total: "13.0 TB",
          status: "DISK_OK",
          temperature_celsius: 36,
        }),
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
  await expect(screen.getByText("Health", { exact: true })).toHaveCount(0);
  await expect(screen.locator(".stat-tile").first().locator(".val")).toHaveText("12%");
  await expect(screen.getByRole("meter", { name: "Data storage used" })).toHaveAttribute(
    "aria-valuenow",
    "40",
  );
  await expect(screen.getByText("5.3 TB of 13.0 TB · 36°C")).toBeVisible();
  await expect(screen.getByText("Media", { exact: true })).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "Search Movies & Series" });
  await expect(search).toHaveAttribute("placeholder", "Search Movies & Series");
  await search.fill("Dune");
  await expect(search).toHaveValue("Dune");
  await expect(screen.getByText("Services", { exact: true })).toHaveCount(0);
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
