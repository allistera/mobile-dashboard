import { defineComponent, ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { restartLive } from "../services/haLive.js";
import Icon from "../components/Icon.jsx";

const NBSP = "\u00A0"; // non-breaking space; reserves the eyebrow line height
const STORAGE_KEY = "homeAssistant";

export default defineComponent({
  name: "HubsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const url = ref("");
    const token = ref("");
    const verifying = ref(false);
    const saved = ref(false);
    const error = ref("");

    onMounted(() => {
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
        url.value = stored.url ?? "";
        token.value = stored.token ?? "";
      } catch {
        // ignore malformed storage
      }
    });

    // Ping the Home Assistant REST API to confirm the URL + token actually
    // work before persisting them. `GET /api/` returns 200 when authorized.
    const onSubmit = async (event) => {
      event.preventDefault();
      error.value = "";
      saved.value = false;

      const base = url.value.trim().replace(/\/+$/, "");
      const key = token.value.trim();
      if (!base || !key) {
        error.value = "Enter both a Home Assistant URL and an API token.";
        return;
      }
      // An https page cannot call an http Home Assistant — the browser blocks
      // every request (and camera image) as mixed content before it leaves.
      // Catch it here with a clear message instead of failing silently later.
      if (window.location.protocol === "https:" && base.startsWith("http://")) {
        error.value =
          "This site is served over https, so the browser will block an http " +
          "Home Assistant URL (mixed content). Use an https URL — e.g. a " +
          "Cloudflare tunnel or Nabu Casa remote URL.";
        return;
      }

      verifying.value = true;
      try {
        const response = await fetch(`${base}/api/`, {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (response.status === 401 || response.status === 403) {
          throw new Error("Connection refused — the API token was rejected.");
        }
        if (!response.ok) {
          throw new Error(`Home Assistant responded with status ${response.status}.`);
        }
        // verified — safe to persist
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ url: base, token: key }));
        saved.value = true;
        restartLive(); // reconnect the live push with the new URL/token
      } catch (err) {
        // A failed fetch (bad URL, host down, CORS, mixed content) rejects as
        // a TypeError with no useful status, so give an actionable message.
        error.value =
          err instanceof TypeError
            ? "Could not reach Home Assistant. Check the URL is correct, reachable, and allows this origin (CORS)."
            : err.message;
      } finally {
        verifying.value = false;
      }
    };

    const onInput = (target) => (event) => {
      target.value = event.target.value;
      saved.value = false;
      error.value = "";
    };

    return () => (
      <section class="subpage" id="screen-hubs">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Connected hubs
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        <p class="subtle">Connect a Home Assistant instance to control it from this dashboard.</p>

        <form class="hub-form" onSubmit={onSubmit}>
          <label class="field">
            <span class="field-label">Home Assistant URL</span>
            <input
              class="input"
              type="url"
              inputmode="url"
              autocomplete="off"
              placeholder="https://homeassistant.local:8123"
              value={url.value}
              onInput={onInput(url)}
            />
          </label>

          <label class="field">
            <span class="field-label">API Token</span>
            <input
              class="input"
              type="password"
              autocomplete="off"
              placeholder="Long-lived access token"
              value={token.value}
              onInput={onInput(token)}
            />
          </label>

          <button type="submit" class="btn-primary" disabled={verifying.value}>
            <Icon name={verifying.value ? "sync" : "save"} fill class={{ spin: verifying.value }} />
            {verifying.value ? "Connecting…" : "Save"}
          </button>

          {error.value && (
            <div class="form-error" role="alert">
              <Icon name="error" fill />
              {error.value}
            </div>
          )}

          {saved.value && (
            <div class="save-note">
              <Icon name="check_circle" fill />
              Connected and saved on this device
            </div>
          )}
        </form>
      </section>
    );
  },
});
