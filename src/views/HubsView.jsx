import { defineComponent, ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { restartLive } from "../services/haLive.js";
import { clearConfig, getConfig, saveConfig, verifyConnection } from "../services/homeAssistant.js";
import { connectionPolicy } from "../data/hubsSpec.js";
import Icon from "../components/Icon.jsx";

const NBSP = "\u00A0"; // non-breaking space; reserves the eyebrow line height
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
    const persist = ref(connectionPolicy.defaultCredentialStorage === "persistent");

    onMounted(() => {
      const stored = getConfig();
      if (stored) {
        url.value = stored.url;
        token.value = stored.token;
        persist.value = stored.persistent;
        saved.value = true;
      }
    });

    // Ping the Home Assistant REST API to confirm the URL + token actually
    // work before persisting them. `GET /api/` returns 200 when authorized.
    const onSubmit = async (event) => {
      event.preventDefault();
      error.value = "";
      saved.value = false;

      const key = token.value.trim();
      if (!url.value.trim() || !key) {
        error.value = "Enter both a Home Assistant URL and an API token.";
        return;
      }

      verifying.value = true;
      try {
        const verified = await verifyConnection({ url: url.value, token: key });
        saveConfig(verified, { persist: persist.value });
        url.value = verified.url;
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

    const disconnect = () => {
      clearConfig();
      url.value = "";
      token.value = "";
      persist.value = false;
      saved.value = false;
      error.value = "";
      restartLive();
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

          {connectionPolicy.allowPersistentCredentials && (
            <label class="check-row">
              <input
                type="checkbox"
                checked={persist.value}
                onChange={(event) => {
                  persist.value = event.target.checked;
                  saved.value = false;
                }}
              />
              <span>Keep me connected on this device</span>
            </label>
          )}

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
              Connected {persist.value ? "and saved on this device" : "for this session"}
            </div>
          )}

          {getConfig() && (
            <button type="button" class="btn-quiet" onClick={disconnect}>
              <Icon name="link_off" />
              Disconnect Home Assistant
            </button>
          )}
        </form>
      </section>
    );
  },
});
