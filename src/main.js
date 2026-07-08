import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router/index.js";
import App from "./App.jsx";
import "./assets/styles.css";
import { registerSW } from "virtual:pwa-register";

// Register Service Worker for PWA
registerSW({ immediate: true });

// iOS Safari ignores `user-scalable=no`, so block its pinch-zoom gesture
// directly. `touch-action: manipulation` (CSS) covers double-tap zoom.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

// Apply persisted theme preference before mounting
const theme = localStorage.getItem("theme");
if (theme === "dark" || (!theme && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
  document.body.classList.add("dark-mode");
  document.body.classList.remove("light-mode");
} else {
  document.body.classList.remove("dark-mode");
  document.body.classList.add("light-mode");
}

createApp(App).use(createPinia()).use(router).mount("#app");
