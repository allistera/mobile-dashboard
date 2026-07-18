import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router/index.js";
import App from "./App.jsx";
import "./assets/styles.css";
import { registerSW } from "virtual:pwa-register";
import { initSentry } from "./services/sentry.js";
import { initTheme } from "./services/theme.js";

// Register Service Worker for PWA
registerSW({ immediate: true });

// iOS Safari ignores `user-scalable=no`, so block its pinch-zoom gesture
// directly. `touch-action: manipulation` (CSS) covers double-tap zoom.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

// Apply persisted appearance preference (light | dark | system) before mounting
initTheme();

const app = createApp(App);
initSentry(app, router);
app.use(createPinia()).use(router).mount("#app");
