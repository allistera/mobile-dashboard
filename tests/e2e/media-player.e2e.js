import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const HA_URL = "http://ha.test";

/* A playing player that supports everything the full-screen view offers
   (same supported_features as a Music Assistant Sonos). */
const player = {
  entity_id: "media_player.living_room_apple_tv",
  state: "playing",
  attributes: {
    friendly_name: "Shower speakers",
    supported_features: 8322623,
    media_title: "Test Track",
    media_artist: "Test Artist",
    media_album_name: "Test Album",
    media_duration: 294,
    media_position: 45,
    media_position_updated_at: new Date().toISOString(),
    volume_level: 0.22,
    is_volume_muted: false,
    shuffle: false,
    repeat: "off",
    app_name: "Spotify",
    source: "Music Assistant Queue",
    source_list: ["TV", "Music", "Music Assistant Queue"],
    entity_picture: "/art.png",
  },
};

test("expands the media player to full screen and controls the player", async ({ page }) => {
  await page.addInitScript((url) => {
    sessionStorage.setItem("homeAssistant", JSON.stringify({ url, token: "token" }));
  }, HA_URL);
  await page.route(`${HA_URL}/api/states`, (route) => route.fulfill({ json: [player] }));
  await page.route(`${HA_URL}/art.png`, async (route) =>
    route.fulfill({ contentType: "image/png", body: await readFile("public/pwa-512x512.png") }),
  );
  const calls = [];
  await page.route(`${HA_URL}/api/services/**`, async (route) => {
    calls.push({ url: route.request().url(), body: route.request().postDataJSON() });
    await route.fulfill({ json: [] });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Open media player" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Open full screen player" }).click();

  await expect(dialog.getByText("Spotify", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Test Artist · Test Album")).toBeVisible();
  for (const name of ["Actions", "Library", "Theme"]) {
    await expect(dialog.getByRole("button", { name })).toBeVisible();
  }

  await dialog.getByRole("button", { name: "Shuffle" }).click();
  await expect
    .poll(() => calls.at(-1))
    .toEqual({
      url: `${HA_URL}/api/services/media_player/shuffle_set`,
      body: { shuffle: true, entity_id: "media_player.living_room_apple_tv" },
    });

  await dialog.getByRole("button", { name: "Actions" }).click();
  // only the sources listed in home.yaml are offered
  await expect(dialog.getByRole("button", { name: "TV", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Music", exact: true }).click();
  await expect
    .poll(() => calls.at(-1)?.url)
    .toBe(`${HA_URL}/api/services/media_player/select_source`);

  await dialog.getByRole("button", { name: "Close player" }).click();
  await expect(dialog).toBeHidden();
  // reopening starts from the compact popup again
  await page.getByRole("button", { name: "Open media player" }).click();
  await expect(dialog.getByRole("button", { name: "Open full screen player" })).toBeVisible();
});

test("shows Apple TV remote keys in place of the artwork", async ({ page }) => {
  await page.addInitScript((url) => {
    sessionStorage.setItem("homeAssistant", JSON.stringify({ url, token: "token" }));
  }, HA_URL);
  await page.route(`${HA_URL}/api/states`, (route) => route.fulfill({ json: [player] }));
  // display registry (readable by non-admin users): the player and its remote
  // share a device on the apple_tv platform
  await page.routeWebSocket(/ha\.test/, (ws) => {
    ws.send(JSON.stringify({ type: "auth_required" }));
    ws.onMessage((raw) => {
      const message = JSON.parse(raw);
      if (message.type === "auth") return ws.send(JSON.stringify({ type: "auth_ok" }));
      const result =
        message.type === "config/entity_registry/list_for_display"
          ? {
              entities: [
                { ei: "media_player.living_room_apple_tv", pl: "apple_tv", di: "atv" },
                { ei: "remote.living_room_apple_tv", pl: "apple_tv", di: "atv" },
              ],
            }
          : null;
      ws.send(JSON.stringify({ id: message.id, type: "result", success: true, result }));
    });
  });
  const calls = [];
  await page.route(`${HA_URL}/api/services/**`, async (route) => {
    calls.push({ url: route.request().url(), body: route.request().postDataJSON() });
    await route.fulfill({ json: [] });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Open media player" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Open full screen player" }).click();
  await expect(dialog.getByRole("button", { name: "Theme" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remote" }).click();

  const remote = dialog.getByRole("group", { name: "Apple TV remote" });
  for (const name of ["Up", "Down", "Left", "Right", "Select", "Back", "Home"]) {
    await expect(remote.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await remote.getByRole("button", { name: "Back" }).click();
  await expect
    .poll(() => calls.at(-1))
    .toEqual({
      url: `${HA_URL}/api/services/remote/send_command`,
      body: { entity_id: "remote.living_room_apple_tv", command: "menu" },
    });
});
