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

test("searches Seerr on Enter and lists the matches", async ({ page }) => {
  await page.addInitScript((url) => {
    sessionStorage.setItem("seerr", JSON.stringify({ url, token: "good-key" }));
  }, SEERR_URL);
  await page.route("https://image.tmdb.org/**", (route) => route.abort());
  const searches = [];
  let releaseSlow;
  const slow = new Promise((resolve) => (releaseSlow = resolve));
  await page.route(`${SEERR_URL}/api/v1/search?**`, async (route) => {
    const query = new URL(route.request().url()).searchParams.get("query");
    searches.push(query);
    if (query === "broken") return route.fulfill({ status: 500, json: {} });
    if (query === "slow") await slow;
    const title = query === "slow" ? "Stale result" : "Dune";
    return route.fulfill({
      json: {
        results:
          query === "nothing"
            ? []
            : [
                {
                  id: 1,
                  mediaType: "movie",
                  title,
                  releaseDate: "2021-09-15",
                  mediaInfo: { status: 5 },
                },
              ],
      },
    });
  });
  await page.goto("/unraid");
  const box = page.getByRole("searchbox", { name: "Search Movies & Series" });
  const results = page.getByRole("list", { name: "Search results" });

  await box.fill("dune");
  expect(searches).toEqual([]); // typing alone does not search
  await box.press("Enter");
  await expect(results.getByRole("listitem")).toHaveText(/Dune.*Movie · 2021.*Available/);

  await box.fill("nothing");
  await box.press("Enter");
  await expect(page.getByText("No movies or series found.")).toBeVisible();
  await expect(results).toHaveCount(0);

  await box.fill("broken");
  await box.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Seerr responded with status 500.");

  await box.fill("slow");
  await box.press("Enter");
  await expect(page.getByText("Searching…")).toBeVisible();
  await box.fill("dune");
  await box.press("Enter");
  await expect(results).toContainText("Dune");
  const staleResponse = page.waitForResponse((response) => response.url().includes("query=slow"));
  releaseSlow();
  await (await staleResponse).finished();
  await expect(results).not.toContainText("Stale result");
});

test("points to the Seerr settings when it is not connected", async ({ page }) => {
  await page.goto("/unraid");
  await page.getByRole("link", { name: "Connect Seerr" }).click();
  await expect(page).toHaveURL(/\/integrations\/seerr$/);
});

test("requests a search result that is not in the library yet", async ({ page }) => {
  await page.addInitScript((url) => {
    sessionStorage.setItem("seerr", JSON.stringify({ url, token: "good-key" }));
  }, SEERR_URL);
  await page.route(`${SEERR_URL}/api/v1/search?**`, (route) =>
    route.fulfill({
      json: {
        results: [
          { id: 1, mediaType: "movie", title: "Dune", mediaInfo: { status: 2 } },
          { id: 2, mediaType: "tv", name: "Prophecy" },
        ],
      },
    }),
  );
  const sent = [];
  await page.route(`${SEERR_URL}/api/v1/request`, (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 403, json: { message: "Series Quota exceeded." } })
      : route.fulfill({ status: 201, json: { id: 7 } });
  });
  await page.goto("/unraid");
  const box = page.getByRole("searchbox", { name: "Search Movies & Series" });
  await box.fill("dune");
  await box.press("Enter");

  const rows = page.getByRole("list", { name: "Search results" }).getByRole("listitem");
  await expect(rows.nth(0)).toContainText("Requested");
  await expect(rows.nth(0).getByRole("button")).toHaveCount(0);

  const button = page.getByRole("button", { name: "Request Prophecy" });
  await button.click();
  await expect(page.getByRole("alert")).toContainText("Series Quota exceeded.");
  await button.click();
  await expect(rows.nth(1)).toContainText("Requested");
  await expect(button).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(sent).toEqual(Array(2).fill({ mediaType: "tv", mediaId: 2, seasons: "all" }));
});
