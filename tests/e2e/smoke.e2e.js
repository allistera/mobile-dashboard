import { expect, test } from "@playwright/test";

test("navigates between primary dashboard screens", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("#screen-home .h1")).toHaveText("Welcome home");
  await page.getByRole("button", { name: "rooms" }).click();

  await expect(page).toHaveURL(/\/rooms$/);
  await expect(page.locator("#screen-rooms .h1")).toHaveText("Rooms");
  await expect(page.getByRole("button", { name: "rooms" })).toHaveAttribute("aria-current", "page");

  await page.locator("#screen-rooms .roomcard").filter({ hasText: "Living Room" }).click();

  await expect(page).toHaveURL(/\/rooms\/living-room$/);
  await expect(page.getByRole("button", { name: "All off" })).toBeVisible();
  await expect(page.getByText("Scenes", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back", exact: true }).click();

  await page.getByRole("button", { name: "security" }).click();
  await expect(page.getByText("View all", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "History" }).click();

  await expect(page).toHaveURL(/\/events$/);
  await expect(page.locator("#screen-events .h1")).toHaveText("Events");
});

test("opens settings from the home avatar instead of the bottom nav", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".bottomnav button")).toHaveCount(3);
  await page.locator("#screen-home").getByRole("button", { name: "Settings" }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator("#screen-profile")).toBeVisible();
  await page.getByRole("button", { name: "home", exact: true }).click();
  await expect(page.locator("#screen-home .h1")).toHaveText("Welcome home");
});

test("opens the home media player and returns focus on dismissal", async ({ page }) => {
  await page.goto("/");
  const opener = page.getByRole("button", { name: "Open media player" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Next track" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("opens the room media player from the room detail media card", async ({ page }) => {
  await page.goto("/rooms/living-room");
  const opener = page.getByRole("button", { name: "Open media player" });
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Next track" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
