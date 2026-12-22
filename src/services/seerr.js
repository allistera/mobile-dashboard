/* Seerr connection. `auth/me` needs a valid key and only reads the account the
   key acts as; the public `status` endpoint would accept any token. */
import { createConnection } from "./connection.js";

export const seerrConnection = createConnection({
  name: "Seerr",
  storageKey: "seerr",
  probe: {
    path: "/api/v1/auth/me",
    headers: (token) => ({ "X-Api-Key": token }),
    identify: (body) => Number.isInteger(body?.id),
  },
});

const REQUESTED = { label: "Requested", available: false };

/* Seerr's MediaStatus values that need no new request: 2 awaits approval, 3 is
   approved. The rest (unknown, blocklisted, deleted) aren't in the library. */
const MEDIA_STATUS = {
  2: REQUESTED,
  3: REQUESTED,
  4: { label: "Partly available", available: true },
  5: { label: "Available", available: true },
};

const MAX_RESULTS = 5;
const POSTER_BASE = "https://image.tmdb.org/t/p/w154"; // posterPath is TMDB-relative

function toResult(item) {
  const movie = item.mediaType === "movie";
  return {
    id: `${item.mediaType}-${item.id}`,
    mediaType: item.mediaType,
    mediaId: item.id,
    title: movie ? item.title : item.name,
    type: movie ? "Movie" : "Series",
    year: ((movie ? item.releaseDate : item.firstAirDate) ?? "").slice(0, 4),
    poster: item.posterPath ? `${POSTER_BASE}${item.posterPath}` : "",
    status: MEDIA_STATUS[item.mediaInfo?.status] ?? null,
  };
}

/* The best few matches for a title. Seerr also returns people and
   collections, which are dropped. */
export async function searchMedia(query) {
  // not URLSearchParams: Seerr rejects "+" as a reserved character
  const body = await seerrConnection.fetchJson(
    `/api/v1/search?query=${encodeURIComponent(query)}&page=1`,
  );
  if (!Array.isArray(body?.results)) throw new Error("Seerr sent an unexpected response.");
  return body.results
    .filter((item) => item.mediaType === "movie" || item.mediaType === "tv")
    .slice(0, MAX_RESULTS)
    .map(toResult);
}

/* Request a search result (every season of a series); resolves with its new
   status. */
export async function requestMedia({ mediaType, mediaId }) {
  const series = mediaType === "tv" ? { seasons: "all" } : null;
  const body = await seerrConnection.postJson("/api/v1/request", {
    mediaType,
    mediaId,
    ...series,
  });
  // "no seasons left to request" arrives as a 202 with only a message
  if (!Number.isInteger(body?.id)) {
    throw new Error(body?.message ?? "Seerr sent an unexpected response.");
  }
  return REQUESTED;
}
