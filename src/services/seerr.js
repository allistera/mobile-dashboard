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
