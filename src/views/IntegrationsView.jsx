import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useEscape } from "../composables/useEscape.js";
import { wsCommands } from "../services/homeAssistant.js";
import Icon from "../components/Icon.jsx";

const NBSP = " "; // non-breaking space; reserves the eyebrow line height
const POLL_MS = 60000; // integrations change rarely; each poll is a fresh WS

/* Config-entry state → pill label + tone. Anything unlisted reads as-is with
   the neutral tone so a new HA state can't render an empty pill. */
const STATE_PILLS = {
  loaded: { label: "Loaded", tone: "ok" },
  setup_error: { label: "Error", tone: "warn" },
  migration_error: { label: "Error", tone: "warn" },
  failed_unload: { label: "Error", tone: "warn" },
  setup_retry: { label: "Retrying", tone: "warn" },
  setup_in_progress: { label: "Starting", tone: "idle" },
  not_loaded: { label: "Not loaded", tone: "idle" },
};

export default defineComponent({
  name: "IntegrationsView",
  setup() {
    const router = useRouter();
    const close = () => router.push("/profile");
    useEscape(close);

    const integrations = ref([]); // { id, title, domain, pill, tone, iconFailed } A→Z
    const error = ref("");
    const loaded = ref(false);

    // Config entries live behind the WebSocket API only (config_entries/get);
    // one entry per set-up integration: title, domain, and setup state.
    onMounted(() => {
      const refresh = async () => {
        try {
          const [entries] = await wsCommands([{ type: "config_entries/get" }]);
          const failedIcons = new Set(
            integrations.value.filter((item) => item.iconFailed).map((item) => item.domain),
          );
          integrations.value = entries
            .map((entry) => {
              const pill = entry.disabled_by
                ? { label: "Disabled", tone: "idle" }
                : (STATE_PILLS[entry.state] ?? { label: entry.state, tone: "idle" });
              return {
                id: entry.entry_id,
                title: entry.title || entry.domain,
                domain: entry.domain,
                pill: pill.label,
                tone: pill.tone,
                iconFailed: failedIcons.has(entry.domain),
              };
            })
            .sort((a, b) => a.title.localeCompare(b.title));
          error.value = "";
        } catch (err) {
          error.value = err.message;
        } finally {
          loaded.value = true;
        }
      };
      refresh();
      const timer = setInterval(refresh, POLL_MS);
      onUnmounted(() => clearInterval(timer));
    });

    return () => (
      <section class="subpage" id="screen-integrations">
        <div class="row-between" style="padding-top:4px">
          <div>
            {/* invisible eyebrow reserves a line so the title lands exactly where "Welcome home" sits */}
            <div class="eyebrow" aria-hidden="true">
              {NBSP}
            </div>
            <div class="h1" style="font-size:25px;margin-top:1px">
              Integrations
            </div>
          </div>
          <button type="button" class="iconbtn" aria-label="Back" onClick={close}>
            <Icon name="arrow_back" />
          </button>
        </div>

        {error.value && (
          <div class="form-error" role="alert">
            <Icon name="error" fill />
            {error.value}
          </div>
        )}

        {!error.value && loaded.value && !integrations.value.length && (
          <p class="subtle">No integrations found.</p>
        )}

        {integrations.value.length > 0 && (
          <div class="group" style="margin-bottom:2px">
            <div class="ghead">
              <span class="gt">Integrations</span>
              <span class="gc">
                {integrations.value.filter((item) => item.tone === "ok").length} of{" "}
                {integrations.value.length} loaded
              </span>
            </div>
            {integrations.value.map((item) => (
              <div class="devrow" key={item.id}>
                <div class="ic off">
                  {item.iconFailed ? (
                    <Icon name="extension" fill />
                  ) : (
                    <img
                      src={`https://brands.home-assistant.io/${item.domain}/icon.png`}
                      alt=""
                      style="width:24px;height:24px;object-fit:contain"
                      loading="lazy"
                      onError={() => (item.iconFailed = true)}
                    />
                  )}
                </div>
                <div class="body">
                  <div class="line">
                    <span class="nm">{item.title}</span>
                  </div>
                  <div class="auto-sub">{item.domain}</div>
                </div>
                <div class={["pill-status", item.tone]}>
                  <span class="pd"></span>
                  {item.pill}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  },
});
