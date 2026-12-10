import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router/index.js";
import App from "./App.jsx";
import "./assets/styles.css";
import { registerSW } from "virtual:pwa-register";
import { initTheme } from "./services/theme.js";
import { offerUpdate, scheduleUpdateChecks } from "./services/appUpdate.js";

// Register the service worker. New deploys are offered through a banner
// (see services/appUpdate.js) rather than reloading the app mid-task.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh: () => offerUpdate(() => updateSW(true)),
  onRegisteredSW: (_url, registration) => scheduleUpdateChecks(registration),
});

// iOS Safari ignores `user-scalable=no`, so block its pinch-zoom gesture
// directly. `touch-action: manipulation` (CSS) covers double-tap zoom.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

// Apply persisted appearance preference (light | dark | system) before mounting
initTheme();

createApp(App).use(createPinia()).use(router).mount("#app");
