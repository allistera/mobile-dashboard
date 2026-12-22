import { defineComponent, ref } from "vue";
import { RouterLink } from "vue-router";
import { requestMedia, searchMedia, seerrConnection } from "../services/seerr.js";
import Icon from "./Icon.jsx";

/* Search box that looks up movies and series in Seerr on Enter and lists the
   matches underneath, each with its library status or a Request button. */
export default defineComponent({
  name: "MediaSearch",
  setup() {
    const connected = seerrConnection.get() !== null;
    const query = ref("");
    const results = ref(null); // null until a search has finished
    const searching = ref(false);
    const error = ref("");
    const requesting = ref([]); // ids of results with a request in flight
    const requested = ref(""); // announced once a request succeeds
    let latest = 0; // only the newest search may update the list

    const onSubmit = async (event) => {
      event.preventDefault();
      const search = ++latest;
      const text = query.value.trim();
      results.value = null;
      error.value = "";
      requested.value = "";
      searching.value = Boolean(text);
      if (!text) return;
      try {
        const found = await searchMedia(text);
        if (search === latest) results.value = found;
      } catch (err) {
        if (search === latest) error.value = err.message;
      } finally {
        if (search === latest) searching.value = false;
      }
    };

    const request = async (item) => {
      error.value = "";
      requested.value = "";
      requesting.value.push(item.id);
      try {
        item.status = await requestMedia(item);
        requested.value = `Requested ${item.title}.`;
      } catch (err) {
        error.value = `Could not request ${item.title}. ${err.message}`;
      } finally {
        requesting.value = requesting.value.filter((id) => id !== item.id);
      }
    };

    const renderResult = (item) => (
      <li class="listrow" key={item.id}>
        {item.poster ? (
          <div class="thumb">
            <img src={item.poster} alt="" loading="lazy" />
          </div>
        ) : (
          <div class="iconcell">
            <Icon name="movie" fill />
          </div>
        )}
        <div class="meta">
          <div class="t">{item.title}</div>
          <div class="s">{[item.type, item.year].filter(Boolean).join(" · ")}</div>
        </div>
        {item.status ? (
          <div class={["pill-status", item.status.available ? "ok" : "warn"]}>
            <span class="pd"></span>
            {item.status.label}
          </div>
        ) : (
          <button
            type="button"
            class="request-btn"
            aria-label={`Request ${item.title}`}
            disabled={requesting.value.includes(item.id)}
            onClick={() => request(item)}
          >
            {requesting.value.includes(item.id) ? "Requesting…" : "Request"}
          </button>
        )}
      </li>
    );

    return () => (
      <>
        <form role="search" onSubmit={onSubmit}>
          <input
            type="search"
            class="input"
            aria-label="Search Movies & Series"
            placeholder="Search Movies & Series"
            autocomplete="off"
            enterkeyhint="search"
            value={query.value}
            onInput={(event) => (query.value = event.target.value)}
          />
        </form>
        {!connected && (
          <p class="subtle">
            <RouterLink to="/integrations/seerr" class="section-link accent">
              Connect Seerr
            </RouterLink>{" "}
            to search.
          </p>
        )}
        <p class="subtle" role="status">
          {searching.value
            ? "Searching…"
            : results.value?.length === 0
              ? "No movies or series found."
              : requested.value}
        </p>
        {connected && error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}
        {results.value?.length > 0 && (
          <ul class="list media-results" aria-label="Search results">
            {results.value.map(renderResult)}
          </ul>
        )}
      </>
    );
  },
});
