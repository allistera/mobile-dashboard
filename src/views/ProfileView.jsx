import { defineComponent, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";
import {
  fetchStatesMap,
  fetchUserName,
  getConfig,
  statesRefreshFailing,
} from "../services/homeAssistant.js";
import { isLive } from "../services/haLive.js";
import { usePollWhileVisible } from "../composables/usePollWhileVisible.js";
import { getStoredTheme, resolveTheme, setTheme } from "../services/theme.js";

const THEME_SEGMENTS = [
  { id: "light", label: "Light", icon: "light_mode" },
  { id: "dark", label: "Dark", icon: "dark_mode" },
  { id: "system", label: "System", icon: "contrast" },
];

const sections = [
  {
    id: "general",
    label: "General",
    rows: [
      { id: "appearance", icon: "contrast", label: "Appearance" },
      { id: "notifications", icon: "notifications", label: "Notifications", to: "/notifications" },
    ],
  },
  {
    id: "home_assistant",
    label: "Home Assistant",
    rows: [
      { id: "hubs", icon: "hub", label: "Connected hubs", to: "/hubs" },
      { id: "events", icon: "bolt", label: "Events", to: "/events" },
      { id: "automations", icon: "tune", label: "Automations", to: "/automations" },
    ],
  },
  {
    id: "integrations",
    label: "Integrations",
    rows: [
      { id: "seerr", icon: "movie", label: "Seerr", to: "/integrations/seerr" },
      { id: "sabnzbd", icon: "download", label: "SABnzbd", to: "/integrations/sabnzbd" },
    ],
  },
];

function appearanceIcon(preference) {
  if (preference === "light") return "light_mode";
  if (preference === "dark") return "dark_mode";
  return "contrast";
}

export default defineComponent({
  name: "ProfileView",
  setup() {
    const router = useRouter();

    const themePreference = ref(getStoredTheme());
    const chooseTheme = (preference) => {
      const result = setTheme(preference);
      themePreference.value = result.preference;
    };

    // Status dot for the hub row. A live socket plus a REST refresh that
    // hasn't failed proves HA is reachable without another download; the
    // socket alone doesn't (CORS blocks REST but not WebSockets), so otherwise
    // fall back to the shared, briefly cached states dump.
    const isHubConnected = ref(null);
    const checkConnection = async () => {
      if (isLive() && !statesRefreshFailing()) {
        isHubConnected.value = true;
        return;
      }
      try {
        await fetchStatesMap();
        isHubConnected.value = true;
      } catch {
        isHubConnected.value = false;
      }
    };
    usePollWhileVisible(checkConnection, 10000);

    // The signed-in Home Assistant user's name, so no personal details ship in
    // the (public) app itself.
    const userName = ref("");
    onMounted(async () => {
      if (getConfig()) userName.value = await fetchUserName().catch(() => "");
    });

    const renderRow = (row) => {
      if (row.id === "appearance") {
        const preference = themePreference.value;
        const resolved = resolveTheme(preference);
        return (
          <div class="prow theme-row" key={row.id}>
            <div class="theme-row-head">
              <div class="ic">
                <Icon name={appearanceIcon(preference)} fill={resolved === "dark"} />
              </div>
              <div class="lbl">{row.label}</div>
            </div>
            <div class="segmented theme-segmented" role="radiogroup" aria-label="Appearance">
              {THEME_SEGMENTS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  class={["seg", { active: preference === option.id }]}
                  role="radio"
                  aria-checked={preference === option.id ? "true" : "false"}
                  aria-label={option.label}
                  onClick={() => chooseTheme(option.id)}
                >
                  <Icon name={option.icon} fill={preference === option.id} />
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        );
      }

      const open = row.to ? () => router.push(row.to) : undefined;
      return (
        <div
          class="prow"
          key={row.id}
          role={open ? "button" : undefined}
          tabindex={open ? 0 : undefined}
          onClick={open}
          onKeydown={
            open
              ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    open();
                  }
                }
              : undefined
          }
        >
          <div class="ic">
            <Icon name={row.icon} fill />
          </div>
          <div class="lbl">{row.label}</div>
          {row.id === "hubs" && isHubConnected.value !== null && (
            <div
              role="status"
              aria-label={isHubConnected.value ? "Connected" : "Disconnected"}
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "50%",
                background: isHubConnected.value ? "oklch(0.72 0.15 150)" : "oklch(0.65 0.15 40)",
                boxShadow: isHubConnected.value
                  ? "0 0 6px oklch(0.72 0.15 150)"
                  : "0 0 6px oklch(0.65 0.15 40)",
                marginRight: "4px",
              }}
            ></div>
          )}
          <div class="chev">
            <Icon name="chevron_right" />
          </div>
        </div>
      );
    };

    return () => (
      <section class="screen" id="screen-profile" style="gap:20px">
        <div class="profile-head">
          <Avatar />
          <div class="nm">{userName.value || "Settings"}</div>
        </div>

        <div style="display:flex;flex-direction:column;gap:18px;margin-top:6px">
          {sections.map((section) => (
            <div key={section.id} style="display:flex;flex-direction:column;gap:8px">
              <div
                class="ghead"
                style="display:flex;justify-content:space-between;align-items:center;padding:0 6px;margin-bottom:2px"
              >
                <span
                  class="gt"
                  style="font-size:12px;font-weight:700;color:var(--ink-section);text-transform:uppercase;letter-spacing:0.06em;opacity:0.85"
                >
                  {section.label}
                </span>
              </div>
              <div style="display:flex;flex-direction:column;gap:10px">
                {section.rows.map(renderRow)}
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  },
});
