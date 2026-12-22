import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { searchMedia, seerrConnection } from "./seerr.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

const credentials = { url: "https://seerr.example/", token: " key " };
const respondWith = (body, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("Seerr connection", () => {
  beforeEach(() => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verifies the key against an authenticated endpoint", async () => {
    const fetchMock = respondWith('{"id":1}');
    await expect(seerrConnection.verify(credentials)).resolves.toEqual({
      url: "https://seerr.example",
      token: "key",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://seerr.example/api/v1/auth/me",
      expect.objectContaining({ headers: { "X-Api-Key": "key" } }),
    );
  });

  it.each([
    ["a rejected key", '{"status":403}', 403, "the API token was rejected"],
    ["a server error", "{}", 500, "Seerr responded with status 500."],
    ["another service", "<html></html>", 200, "did not identify itself as Seerr"],
  ])("refuses %s", async (_case, body, status, message) => {
    respondWith(body, status);
    await expect(seerrConnection.verify(credentials)).rejects.toThrow(message);
  });

  it("keeps its credentials separate from Home Assistant's", () => {
    sessionStorage.setItem("homeAssistant", "ha");
    seerrConnection.save(credentials, { persist: true });
    expect(seerrConnection.get()).toEqual({
      url: "https://seerr.example",
      token: "key",
      persistent: true,
    });
    seerrConnection.clear();
    expect(seerrConnection.get()).toBeNull();
    expect(sessionStorage.getItem("homeAssistant")).toBe("ha");
  });

  it("searches the saved server and keeps only movies and series", async () => {
    seerrConnection.save(credentials);
    const fetchMock = respondWith(
      JSON.stringify({
        results: [
          {
            id: 603,
            mediaType: "movie",
            title: "The Matrix",
            releaseDate: "1999-03-31",
            posterPath: "/matrix.jpg",
            mediaInfo: { status: 5 },
          },
          { id: 6384, mediaType: "person", name: "Keanu Reeves" },
          { id: 2, mediaType: "collection", title: "The Matrix Collection" },
          { id: 603, mediaType: "tv", name: "Matrix", mediaInfo: { status: 1 } },
        ],
      }),
    );
    await expect(searchMedia("the matrix & more")).resolves.toEqual([
      {
        id: "movie-603",
        title: "The Matrix",
        type: "Movie",
        year: "1999",
        poster: "https://image.tmdb.org/t/p/w154/matrix.jpg",
        status: { label: "Available", available: true },
      },
      { id: "tv-603", title: "Matrix", type: "Series", year: "", poster: "", status: null },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://seerr.example/api/v1/search?query=the%20matrix%20%26%20more&page=1",
    );
  });

  it("does not search without a saved connection", async () => {
    const fetchMock = respondWith("{}");
    await expect(searchMedia("dune")).rejects.toThrow("Seerr is not connected.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
