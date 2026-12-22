import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import worker from "./seerr-cors.js";

const URL = "https://seerr.example/api/v1/auth/me";
const DASHBOARD = "https://mobile.home.allisterantosik.com";
const stubSeerr = () => {
  const seerr = vi.fn(async () => new Response('{"status":403}', { status: 403 }));
  vi.stubGlobal("fetch", seerr);
  return seerr;
};
const preflight = (origin) =>
  new Request(URL, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "GET" },
  });

describe("Seerr CORS worker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("answers the dashboard's preflight without calling Seerr", async () => {
    const seerr = stubSeerr();
    const response = await worker.fetch(preflight(DASHBOARD));
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(DASHBOARD);
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("X-Api-Key, Content-Type");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, POST");
    expect(seerr).not.toHaveBeenCalled();
  });

  it("lets the dashboard read Seerr's own answer, including rejections", async () => {
    stubSeerr();
    const response = await worker.fetch(new Request(URL, { headers: { Origin: DASHBOARD } }));
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(DASHBOARD);
    await expect(response.json()).resolves.toEqual({ status: 403 });
  });

  it.each([
    ["another site", new Request(URL, { headers: { Origin: "https://evil.example" } })],
    ["another site's preflight", preflight("https://evil.example")],
    ["Seerr's own pages", new Request(URL)],
  ])("passes %s through untouched", async (_case, request) => {
    const seerr = stubSeerr();
    const response = await worker.fetch(request);
    expect(seerr).toHaveBeenCalledWith(request);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("does not duplicate Vary: Origin when upstream already sends it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { headers: { Vary: "Origin" } })),
    );
    const response = await worker.fetch(new Request(URL, { headers: { Origin: DASHBOARD } }));
    expect(response.headers.get("Vary")).toBe("Origin");
  });

  it("allows local 127.0.0.1 dev server origin", async () => {
    stubSeerr();
    const origin = "http://127.0.0.1:5173";
    const response = await worker.fetch(preflight(origin));
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  });
});
