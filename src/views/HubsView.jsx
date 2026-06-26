import { defineComponent, ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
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
    const saved = ref(false);

    onMounted(() => {
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
        url.value = stored.url ?? "";
        token.value = stored.token ?? "";
      } catch {
        // ignore malformed storage
      }
    });

    const onSubmit = (event) => {
      event.preventDefault();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ url: url.value, token: token.value }));
      saved.value = true;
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
              onInput={(event) => {
                url.value = event.target.value;
                saved.value = false;
              }}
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
              onInput={(event) => {
                token.value = event.target.value;
                saved.value = false;
              }}
            />
          </label>

          <button type="submit" class="btn-primary">
            <Icon name="save" fill />
            Save
          </button>

          {saved.value && (
            <div class="save-note">
              <Icon name="check_circle" fill />
              Saved on this device
            </div>
          )}
        </form>
      </section>
    );
  },
});
