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

test("Living Room shows temperature only at the top and controls TV Lighting as one group", async ({
  page,
}) => {
  await seedConnection(page);
  const entity = "light.living_room_tv_lightning";
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        { entity_id: "sensor.livingroom_temperature_temperature", state: "21", attributes: {} },
        {
          entity_id: "light.living_room_livingroom_light",
          state: "off",
          attributes: { friendly_name: "Livingroom Light" },
        },
        {
          entity_id: "light.living_room_livingroom_light_2",
          state: "off",
          attributes: { friendly_name: "Dining Room" },
        },
        { entity_id: entity, state: "on", attributes: { friendly_name: "TV Lightning" } },
      ],
    }),
  );
  let command;
  await page.route(`${HA_URL}/api/services/light/turn_off`, (route) => {
    command = route.request().postDataJSON();
    return route.fulfill({ json: [] });
  });

  await page.goto("/rooms/living-room");
  await expect(page.locator(".dial .face .val")).toHaveText("21°");
  await expect(page.locator(".climate-card")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Toggle TV Lighting", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".devrow .nm")).toHaveText([
    "Livingroom Light",
    "Dining Room",
    "TV Lighting",
  ]);
  await toggle.click();
  await expect.poll(() => command).toEqual({ entity_id: entity });
});

test("renders Quick stats values with sparkline history graphs and door person detections", async ({
  page,
}) => {
  await seedConnection(page);

  const frontPersonAt = new Date(Date.now() - 12 * 60_000).toISOString();
  const backPersonAt = new Date(Date.now() - 2 * 3600_000).toISOString();
  const backVehicleAt = new Date(Date.now() - 5 * 60_000).toISOString();

  await page.route(`${HA_URL}/api/states`, async (route) => {
    await route.fulfill({
      status: 200,
      json: [
        {
          entity_id: "sensor.downstairs_cupboard_internet_health_speed_test_download",
          state: "118.47",
          attributes: {},
        },
        { entity_id: "sensor.average_indoor_temperature", state: "24.16", attributes: {} },
        {
          entity_id: "binary_sensor.front_door_person_detected",
          state: "off",
          attributes: {},
          last_changed: frontPersonAt,
        },
        {
          entity_id: "binary_sensor.back_garden_person_detected",
          state: "off",
          attributes: {},
          last_changed: backVehicleAt,
        },
      ],
    });
  });

  const series = (entityId, values) =>
    values.map((state, index) => {
      const sample = {
        state: String(state),
        last_changed: new Date(Date.now() - (values.length - index) * 3600_000).toISOString(),
      };
      if (index === 0) sample.entity_id = entityId;
      return sample;
    });
  const historyQueries = [];
  await page.route(`${HA_URL}/api/history/period/**`, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const filter = params.get("filter_entity_id") ?? "";
    historyQueries.push({ filter, noAttributes: params.has("no_attributes") });
    if (filter.startsWith("binary_sensor.")) {
      // only the front door sensor has seen anyone; the back door falls back
      await route.fulfill({
        status: 200,
        json: [
          [
            {
              entity_id: "binary_sensor.front_door_person_detected",
              state: "on",
              last_changed: new Date(Date.now() - 14 * 60_000).toISOString(),
            },
            { state: "off", last_changed: frontPersonAt },
          ],
        ],
      });
      return;
    }
    if (params.has("no_attributes")) {
      await route.fulfill({
        status: 200,
        json: [
          series(
            "sensor.downstairs_cupboard_internet_health_speed_test_download",
            [92.1, 110.4, 87.9, 121.6, 118.47],
          ),
          series("sensor.average_indoor_temperature", [22.8, 23.5, 24.9, 24.16]),
        ],
      });
      return;
    }
    await route.fulfill({
      status: 200,
      json: [
        [
          {
            entity_id: "event.kitchen_back_garden_object_detected",
            state: backPersonAt,
            attributes: { event_type: "person" },
            last_changed: backPersonAt,
          },
          {
            entity_id: "event.kitchen_back_garden_object_detected",
            state: backVehicleAt,
            attributes: { event_type: "vehicle" },
            last_changed: backVehicleAt,
          },
        ],
      ],
    });
  });

  await page.goto("/");

  await expect(page.getByText("Quick stats")).toBeVisible();
  const statTiles = page.locator(".stat-tile");
  await expect(statTiles).toHaveCount(4);
  await expect(statTiles.nth(0)).toContainText("Internet Speed");
  await expect(statTiles.nth(0).locator(".val")).toHaveText("118Mbps"); // 118.47 → 0 decimals
  await expect(statTiles.nth(1).locator(".val")).toHaveText("24.2°C"); // 24.16 → 1 decimal
  await expect(statTiles.nth(2)).toContainText("Front Door");
  await expect(statTiles.nth(2).locator(".val")).toHaveText("12 min ago");
  await expect(statTiles.nth(3)).toContainText("Back Door");
  await expect(statTiles.nth(3).locator(".val")).toHaveText("2 hr ago");
  // sensor tiles draw history line graphs once the history fetch lands
  await expect(statTiles.locator("svg.spark polyline")).toHaveCount(2);
  // the text sits in the top-right corner, fully clear of the graph below it
  for (let i = 0; i < 2; i += 1) {
    const tile = statTiles.nth(i);
    const meta = await tile.locator(".statmeta").boundingBox();
    const spark = await tile.locator("svg.spark").boundingBox();
    expect(meta.y + meta.height).toBeLessThanOrEqual(spark.y);
    const tileBox = await tile.boundingBox();
    expect(meta.x + meta.width).toBeGreaterThan(tileBox.x + tileBox.width / 2); // right-aligned
  }
  expect(historyQueries).toEqual(
    expect.arrayContaining([
      {
        filter:
          "sensor.downstairs_cupboard_internet_health_speed_test_download,sensor.average_indoor_temperature",
        noAttributes: true,
      },
      {
        filter:
          "binary_sensor.front_door_person_detected,binary_sensor.back_garden_person_detected",
        noAttributes: true,
      },
      {
        filter: "event.kitchen_back_garden_object_detected",
        noAttributes: false,
      },
    ]),
  );
});

test("rolls back a failed device command and shows the error banner", async ({ page }) => {
  await seedConnection(page);
  let commandBody;

  await page.route(`${HA_URL}/api/states`, async (route) => {
    await route.fulfill({
      status: 200,
      json: [
        {
          entity_id: "light.living_room_living_room",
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
  const livingRoomToggle = page.getByRole("switch", { name: "Toggle Living Room" });
  await expect(livingRoomToggle).toBeChecked();

  await livingRoomToggle.click();

  await expect(page.getByRole("alert")).toContainText(
    "Home Assistant returned 503 for /api/services/light/turn_off.",
  );
  await expect(livingRoomToggle).toBeChecked();
  expect(commandBody).toEqual({ entity_id: "light.living_room_living_room" });
});

test("shows outdoor temperature above the greeting only when available", async ({ page }) => {
  await seedConnection(page);
  await page.setViewportSize({ width: 320, height: 640 });
  let state = "-12.34";
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        {
          entity_id: "sensor.outdoor_temperature_temperature",
          state,
          attributes: { unit_of_measurement: "°C" },
        },
      ],
    }),
  );
  await page.clock.install();
  await page.goto("/");
  const greeting = page.locator("#screen-home .eyebrow");
  await expect(greeting).toHaveText(/^It's\s-12\.3°C outside$/);
  await page.evaluate(() => document.fonts.ready);
  const heading = await greeting.boundingBox();
  const reading = await greeting.locator(".outdoor-temp").boundingBox();
  const avatar = await page.locator("#screen-home .avatar").boundingBox();
  expect(heading.height).toBeLessThan(reading.height * 1.5);
  expect(reading.x + reading.width).toBeLessThan(avatar.x);

  state = "unavailable";
  await page.clock.fastForward(30_000);
  await expect(greeting).toBeEmpty();
});

test("shows only open doors under the Home greeting and clears the warning on close", async ({
  page,
}) => {
  await seedConnection(page);
  let front = "on";
  let back = "off";
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        { entity_id: "binary_sensor.front_door_contact", state: front, attributes: {} },
        { entity_id: "binary_sensor.back_door_contact", state: back, attributes: {} },
        { entity_id: "binary_sensor.kitchen_motion_occupancy", state: "on", attributes: {} },
      ],
    }),
  );
  await page.clock.install();
  await page.goto("/");
  const warning = page.locator('#screen-home .h1 + [role="alert"]');
  await expect(warning).toHaveText("Front Door is open");
  await expect(warning).toBeVisible();

  back = "on";
  await page.clock.fastForward(30_000);
  await expect(warning).toHaveText("Front Door and Back Door are open");

  front = "off";
  await page.clock.fastForward(30_000);
  await expect(warning).toHaveText("Back Door is open");

  back = "off";
  await page.clock.fastForward(30_000);
  await expect(warning).toHaveCount(0);
});

test("shows the Kitchen light as an on/off control even when HA reports brightness", async ({
  page,
}) => {
  await seedConnection(page);
  await page.route(`${HA_URL}/api/states`, (route) =>
    route.fulfill({
      json: [
        { entity_id: "light.kitchen_kitchen_light", state: "on", attributes: { brightness: 128 } },
      ],
    }),
  );

  await page.goto("/");
  const kitchen = page
    .locator(".tile")
    .filter({ has: page.getByRole("switch", { name: "Toggle Kitchen" }) });
  await expect(kitchen.locator(".stat")).toHaveText("On");
  await expect(kitchen.getByRole("slider")).toHaveCount(0);
});
