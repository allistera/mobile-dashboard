import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router/index.js";
import App from "./App.jsx";
import "./assets/styles.css";

// iOS Safari ignores `user-scalable=no`, so block its pinch-zoom gesture
// directly. `touch-action: manipulation` (CSS) covers double-tap zoom.
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

createApp(App).use(createPinia()).use(router).mount("#app");
