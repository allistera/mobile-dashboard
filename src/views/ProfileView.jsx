import { defineComponent } from "vue";
import { useRouter } from "vue-router";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";

/* `to` makes a row navigate; rows without it are inert (design placeholders). */
const rows = [
  { id: "notifications", icon: "notifications", label: "Notifications" },
  { id: "hubs", icon: "hub", label: "Connected hubs", to: "/hubs" },
  { id: "integrations", icon: "extension", label: "Integrations", to: "/integrations" },
  { id: "events", icon: "bolt", label: "Events", to: "/events" },
  { id: "automations", icon: "tune", label: "Automations", to: "/automations" },
];

export default defineComponent({
  name: "ProfileView",
  setup() {
    const router = useRouter();

    const renderRow = (row) => {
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
          <div class="chev">
            <Icon name="chevron_right" />
          </div>
        </div>
      );
    };

    return () => (
      <section class="screen" id="screen-profile" style="gap:14px">
        <div class="profile-head">
          <Avatar />
          <div style="text-align:center;display:flex;flex-direction:column;gap:10px">
            <div class="nm">Allister Antosik</div>
            <div class="em">allistera@gmail.com</div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">
          {rows.map(renderRow)}
        </div>
      </section>
    );
  },
});
