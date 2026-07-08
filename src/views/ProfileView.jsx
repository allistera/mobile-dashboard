import { defineComponent, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";
import { fetchStatesMap } from "../services/homeAssistant.js";

const sections = [
  {
    id: "general",
    label: "General",
    rows: [
      { id: "dark_mode", icon: "dark_mode", label: "Dark mode" },
      { id: "notifications", icon: "notifications", label: "Notifications", to: "/notifications" },
    ],
  },
  {
    id: "home_assistant",
    label: "Home Assistant",
    rows: [
      { id: "hubs", icon: "hub", label: "Connected hubs", to: "/hubs" },
      { id: "integrations", icon: "extension", label: "Integrations", to: "/integrations" },
      { id: "energy", icon: "electric_meter", label: "Energy", to: "/energy" },
      { id: "events", icon: "bolt", label: "Events", to: "/events" },
      { id: "automations", icon: "tune", label: "Automations", to: "/automations" },
    ],
  },
];

export default defineComponent({
  name: "ProfileView",
  setup() {
    const router = useRouter();

    const isDark = ref(document.body.classList.contains("dark-mode"));
    const toggleDarkMode = () => {
      isDark.value = !isDark.value;
      if (isDark.value) {
        document.body.classList.add("dark-mode");
        document.body.classList.remove("light-mode");
        localStorage.setItem("theme", "dark");
      } else {
        document.body.classList.remove("dark-mode");
        document.body.classList.add("light-mode");
        localStorage.setItem("theme", "light");
      }
    };

    const isHubConnected = ref(null);
    const checkConnection = async () => {
      try {
        await fetchStatesMap();
        isHubConnected.value = true;
      } catch {
        isHubConnected.value = false;
      }
    };

    onMounted(() => {
      checkConnection();
      const timer = setInterval(checkConnection, 10000);
      onUnmounted(() => clearInterval(timer));
    });

    const renderRow = (row) => {
      if (row.id === "dark_mode") {
        return (
          <div
            class="prow"
            key={row.id}
            role="button"
            tabindex={0}
            onClick={toggleDarkMode}
            onKeydown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggleDarkMode();
              }
            }}
          >
            <div class="ic">
              <Icon name="dark_mode" fill={isDark.value} />
            </div>
            <div class="lbl">{row.label}</div>
            <button
              type="button"
              class={["switch", { on: isDark.value }]}
              role="switch"
              aria-checked={isDark.value ? "true" : "false"}
              aria-label="Toggle dark mode"
              style="margin-left: auto;"
            >
              <span class="knob"></span>
            </button>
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
          <div style="text-align:center;display:flex;flex-direction:column;gap:10px">
            <div class="nm">Allister Antosik</div>
            <div class="em">allistera@gmail.com</div>
          </div>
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
