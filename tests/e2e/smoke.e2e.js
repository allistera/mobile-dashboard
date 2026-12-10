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
