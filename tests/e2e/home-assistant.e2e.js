import { expect, test } from "@playwright/test";

const HA_URL = "http://ha.test";
const HA_TOKEN = "browser-test-token";

async function seedConnection(page) {
  await page.addInitScript(
    ({ url, token }) => {
      sessionStorage.setItem("homeAssistant", JSON.stringify({ url, token }));
    },
    { url: HA_URL, token: HA_TOKEN },
  );
}

test("connects to and disconnects from Home Assistant", async ({ page }) => {
  let authorization = "";
  await page.route(`${HA_URL}/api/`, async (route) => {
    authorization = route.request().headers().authorization ?? "";
    await route.fulfill({ status: 200, json: { message: "API running." } });
  });

  await page.goto("/hubs");
  await page.getByLabel("Home Assistant URL").fill(HA_URL);
  await page.getByLabel("API Token").fill(HA_TOKEN);
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.locator(".save-note")).toContainText("Connected for this session");
  expect(authorization).toBe(`Bearer ${HA_TOKEN}`);
  await expect
    .poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("homeAssistant") ?? "null")))
    .toEqual({ url: HA_URL, token: HA_TOKEN });

  await page.getByRole("button", { name: "Disconnect Home Assistant" }).click();

  await expect(page.getByLabel("Home Assistant URL")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Disconnect Home Assistant" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("homeAssistant"))).toBeNull();
});

test("pauses polling while hidden and refreshes immediately on return", async ({ page }) => {
  await seedConnection(page);
  let statesRequests = 0;
  await page.route(`${HA_URL}/api/states`, async (route) => {
    statesRequests += 1;
    await route.fulfill({ status: 200, json: [] });
  });

  const setVisibility = (state) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { value, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);

  await page.clock.install();
  await page.goto("/");
  await expect.poll(() => statesRequests).toBe(1); // refresh on mount

  await page.clock.fastForward(30_000);
  await expect.poll(() => statesRequests).toBe(2); // visible interval tick polls

  await setVisibility("hidden");
  await page.clock.fastForward(30_000); // interval tick while hidden
  await page.waitForTimeout(500); // real-time settle so a wrong request would land
  expect(statesRequests).toBe(2); // hidden tick must not poll

  await setVisibility("visible");
  await expect.poll(() => statesRequests).toBe(3); // immediate catch-up refresh
});

test("rolls back a failed device command and shows the error banner", async ({ page }) => {
  await seedConnection(page);
  let commandBody;

  await page.route(`${HA_URL}/api/states`, async (route) => {
    await route.fulfill({
      status: 200,
      json: [
        {
          entity_id: "light.living_room",
          state: "on",
          attributes: { brightness: 128 },
        },
      ],
    });
  });
  await page.route(`${HA_URL}/api/services/light/turn_off`, async (route) => {
    commandBody = route.request().postDataJSON();
    await route.fulfill({ status: 503, json: { message: "unavailable" } });
  });

  await page.goto("/");
  const livingRoomToggle = page.getByRole("button", { name: "Toggle Living Room" });
  await expect(livingRoomToggle).toHaveClass(/on/);

  await livingRoomToggle.click();

  await expect(page.getByRole("alert")).toContainText(
    "Home Assistant returned 503 for /api/services/light/turn_off.",
  );
  await expect(livingRoomToggle).toHaveClass(/on/);
  expect(commandBody).toEqual({ entity_id: "light.living_room" });
});
