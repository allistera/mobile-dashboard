import { expect, test } from "@playwright/test";

const SEERR_URL = "http://seerr.test";

test("validates and saves a Seerr connection from settings", async ({ page }) => {
  await page.route(`${SEERR_URL}/api/v1/auth/me`, (route) =>
    route.request().headers()["x-api-key"] === "good-key"
      ? route.fulfill({ json: { id: 1 } })
      : route.fulfill({ status: 403, json: { status: 403 } }),
  );
  await page.goto("/profile");
  await expect(page.getByText("Integrations", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Seerr" }).click();
  await expect(page).toHaveURL(/\/integrations\/seerr$/);

  const url = page.getByLabel("Seerr URL");
  const token = page.getByLabel("API Token");
  const stored = () => page.evaluate(() => localStorage.getItem("seerr"));
  await url.fill(SEERR_URL);
  await token.fill("bad-key");
  await page.getByLabel("Keep me connected on this device").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("the API token was rejected");
  expect(await stored()).toBeNull();

  await token.fill("good-key");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".save-note")).toContainText("Connected and saved on this device");

  await page.reload();
  await expect(url).toHaveValue(SEERR_URL);
  await page.getByRole("button", { name: "Disconnect Seerr" }).click();
  await expect(url).toHaveValue("");
  expect(await stored()).toBeNull();
});

test("explains when Seerr cannot be reached from the browser", async ({ page }) => {
  await page.route(`${SEERR_URL}/**`, (route) => route.abort());
  await page.goto("/integrations/seerr");
  await page.getByLabel("Seerr URL").fill(SEERR_URL);
  await page.getByLabel("API Token").fill("key");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("allows this origin (CORS)");
});
