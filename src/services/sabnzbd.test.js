import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fetchDownloads, formatTimeLeft, sabnzbdConnection } from "./sabnzbd.js";

const credentials = { url: "https://sab.example/", token: "key" };
const respondWith = (body) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("SABnzbd", () => {
  beforeEach(() => {
    const values = new Map();
    vi.stubGlobal("localStorage", null);
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => values.get(key) ?? null,
      removeItem: (key) => values.delete(key),
      setItem: (key, value) => values.set(key, value),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verifies the key without putting it in the URL or needing a preflight", async () => {
    const fetchMock = respondWith({ auth: "apikey" });
    await expect(sabnzbdConnection.verify(credentials)).resolves.toEqual({
      url: "https://sab.example",
      token: "key",
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://sab.example/api");
    expect(options.method).toBe("POST");
    expect(options.headers).toEqual({});
    expect(Object.fromEntries(options.body)).toEqual({ mode: "auth", key: "key", output: "json" });
  });

  it.each([
    ["a wrong key", { auth: "badkey" }, "the API token was rejected"],
    ["the add-only NZB key", { auth: "nzbkey" }, "the API token was rejected"],
    ["another service", { hello: 1 }, "did not identify itself as SABnzbd"],
  ])("refuses %s", async (_case, body, message) => {
    respondWith(body);
    await expect(sabnzbdConnection.verify(credentials)).rejects.toThrow(message);
  });

  it("reads the queue's speed, time left and downloads", async () => {
    sabnzbdConnection.save(credentials);
    const fetchMock = respondWith({
      queue: {
        paused: false,
        kbpersec: "12595.20",
        timeleft: "1:05:09",
        noofslots: 7,
        slots: [
          {
            nzo_id: "a",
            filename: "Dune",
            percentage: "42",
            size: "8.1 GB",
            status: "Downloading",
            timeleft: "0:12:05",
          },
        ],
      },
    });
    await expect(fetchDownloads()).resolves.toEqual({
      paused: false,
      speed: "12.3 MB/s",
      timeLeft: "1h 5m",
      more: 6,
      items: [
        {
          id: "a",
          name: "Dune",
          percent: 42,
          size: "8.1 GB",
          status: "Downloading",
          timeLeft: "12m",
        },
      ],
    });
    expect(Object.fromEntries(fetchMock.mock.calls[0][1].body)).toEqual({
      mode: "queue",
      limit: "5",
      apikey: "key",
      output: "json",
    });
  });

  it.each([
    ["2:03:04:05", "2d 3h"],
    ["0:00:40", "under 1m"],
    ["0:00:00", ""],
    [undefined, ""],
  ])("formats a time left of %s as %j", (value, expected) => {
    expect(formatTimeLeft(value)).toBe(expected);
  });
});
