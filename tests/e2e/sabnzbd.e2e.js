import { expect, test } from "@playwright/test";

const SAB_URL = "http://sab.test";
const CORS = { "Access-Control-Allow-Origin": "*" };

test("connects SABnzbd and shows current downloads with speed and time left", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  let slots = [
    {
      nzo_id: "a",
      filename: "A.Very.Long.Release.Name.Without.Any.Spaces.2160p.WEB-DL",
      percentage: "42",
      size: "8.1 GB",
      status: "Downloading",
      timeleft: "0:12:05",
    },
  ];
  let up = true;
  await page.route(`${SAB_URL}/api`, (route) => {
    const fields = new URLSearchParams(route.request().postData());
    if (!up) return route.abort();
    if (fields.get("mode") === "auth") {
      const auth = fields.get("key") === "good-key" ? "apikey" : "badkey";
      return route.fulfill({ headers: CORS, json: { auth } });
    }
    const queue = { paused: false, kbpersec: "12595.2", timeleft: "0:12:05", noofslots: 1, slots };
    return route.fulfill({ headers: CORS, json: { queue } });
  });

  await page.clock.install();
  await page.goto("/unraid");
  await page.getByRole("link", { name: "Connect SABnzbd" }).click();
  await expect(page).toHaveURL(/\/integrations\/sabnzbd$/);
  await page.getByLabel("SABnzbd URL").fill(SAB_URL);
  await page.getByLabel("API Token").fill("bad-key");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("the API token was rejected");
  await page.getByLabel("API Token").fill("good-key");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".save-note")).toContainText("Connected for this session");

  await page.getByRole("button", { name: "unraid" }).click();
  const screen = page.locator("#screen-unraid");
  await expect(screen.getByText("12.3 MB/s · 12m left")).toBeVisible();
  const downloads = page.getByRole("list", { name: "Current downloads" });
  await expect(downloads.getByRole("listitem")).toContainText("8.1 GB · 12m left");
  await expect(downloads.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
  expect(await screen.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  slots = [];
  await page.clock.runFor(5000);
  await expect(screen.getByText("Nothing downloading.")).toBeVisible();
  await expect(screen.getByText("MB/s")).toHaveCount(0);

  up = false;
  await page.clock.runFor(5000);
  await expect(screen.getByRole("alert")).toContainText("Could not reach SABnzbd");
});

test("lists SABnzbd under Integrations in settings", async ({ page }) => {
  await page.goto("/profile");
  await page.getByRole("button", { name: "SABnzbd" }).click();
  await expect(page).toHaveURL(/\/integrations\/sabnzbd$/);
});
