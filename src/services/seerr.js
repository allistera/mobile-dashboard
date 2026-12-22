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

/* Seerr's MediaStatus values worth showing; the rest (unknown, blocklisted,
   deleted) mean the title simply isn't in the library. */
const MEDIA_STATUS = {
  2: { label: "Pending", available: false },
  3: { label: "Requested", available: false },
  4: { label: "Partly available", available: true },
  5: { label: "Available", available: true },
};

const POSTER_BASE = "https://image.tmdb.org/t/p/w154"; // posterPath is TMDB-relative

function toResult(item) {
  const movie = item.mediaType === "movie";
  return {
    id: `${item.mediaType}-${item.id}`,
    title: movie ? item.title : item.name,
    type: movie ? "Movie" : "Series",
    year: ((movie ? item.releaseDate : item.firstAirDate) ?? "").slice(0, 4),
    poster: item.posterPath ? `${POSTER_BASE}${item.posterPath}` : "",
    status: MEDIA_STATUS[item.mediaInfo?.status] ?? null,
  };
}

/* Best matches for a title (Seerr's first page). Seerr also returns people and
   collections, which are dropped. */
export async function searchMedia(query) {
  // not URLSearchParams: Seerr rejects "+" as a reserved character
  const body = await seerrConnection.fetchJson(
    `/api/v1/search?query=${encodeURIComponent(query)}&page=1`,
  );
  if (!Array.isArray(body?.results)) throw new Error("Seerr sent an unexpected response.");
  return body.results
    .filter((item) => item.mediaType === "movie" || item.mediaType === "tv")
    .map(toResult);
}
