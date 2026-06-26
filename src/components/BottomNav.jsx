import { defineComponent, computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import Icon from "./Icon.jsx";

const items = [
  { section: "home", to: "/", icon: "home" },
  { section: "rooms", to: "/rooms", icon: "grid_view" },
  { section: "security", to: "/security", icon: "videocam" },
  { section: "profile", to: "/profile", icon: "settings" },
];

export default defineComponent({
  name: "BottomNav",
  setup() {
    const route = useRoute();
    const router = useRouter();
    const activeSection = computed(() => route.meta.section ?? "home");

    return () => (
      <nav class="bottomnav">
        {items.map((item) => (
          <button
            key={item.section}
            type="button"
            class={["nav-item", { active: activeSection.value === item.section }]}
            aria-label={item.section}
            aria-current={activeSection.value === item.section ? "page" : undefined}
            onClick={() => router.push(item.to)}
          >
            <Icon name={item.icon} />
            <span class="dot"></span>
          </button>
        ))}
      </nav>
    );
  },
});
