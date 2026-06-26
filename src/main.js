import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router/index.js";
import App from "./App.jsx";
import "./assets/styles.css";

createApp(App).use(createPinia()).use(router).mount("#app");
