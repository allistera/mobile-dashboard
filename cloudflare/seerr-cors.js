/* Cloudflare Worker in front of Seerr's API. Seerr sends no CORS headers and
   answers preflight with 405, so browsers block the dashboard; this adds both
   for the origins below. Seerr still does all authentication. */
const ALLOWED_ORIGINS = [
  "https://mobile.home.allisterantosik.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function addVaryOrigin(headers) {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", "Origin");
    return;
  }
  const values = existing.split(",").map((value) => value.trim().toLowerCase());
  if (!values.includes("origin")) headers.append("Vary", "Origin");
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    if (!ALLOWED_ORIGINS.includes(origin)) return fetch(request);

    if (
      request.method === "OPTIONS" &&
      request.headers.get("Access-Control-Request-Method") !== null
    ) {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST",
          "Access-Control-Allow-Headers": "X-Api-Key, Content-Type",
          "Access-Control-Max-Age": "86400",
          Vary: "Origin",
        },
      });
    }

    const upstream = await fetch(request);
    const response = new Response(upstream.body, upstream);
    response.headers.set("Access-Control-Allow-Origin", origin);
    addVaryOrigin(response.headers);
    return response;
  },
};
