import { defineConfig, lazyPlugins } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import yaml from "@modyfi/vite-plugin-yaml";
import { VitePWA } from "vite-plugin-pwa";

// https://vite.dev/config/
export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns: [],
  },
  lint: {
    env: {
      browser: true,
      es2024: true,
    },
    ignorePatterns: ["dist/**", "node_modules/**"],
    rules: {
      "no-unused-vars": "warn",
      "vite-plus/prefer-vite-plus-imports": "error",
      // Store fetch/refresh actions are deliberately fire-and-forget (each
      // handles its own errors); don't require void/await at call sites.
      "typescript/no-floating-promises": "off",
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
  // Import the home-assistant/*.yaml specs (outside src) as JS objects.
  plugins: lazyPlugins(() => [
    vue(),
    vueJsx(),
    yaml(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "inline",
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
        // hls.js is lazy-loaded only when a camera stream opens, and streams
        // need the network anyway — don't make every install pre-download it
        globIgnores: ["**/hls*.js"],
      },
      manifest: {
        name: "Smart Home Dashboard",
        short_name: "Home",
        description: "Sleek mobile-first smart-home control panel.",
        theme_color: "#fffdfa",
        background_color: "#fffdfa",
        display: "standalone",
        orientation: "portrait",
        icons: [
          {
            src: "favicon.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "apple-touch-icon.png",
            sizes: "180x180",
            type: "image/png",
          },
          {
            src: "favicon.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
    }),
  ]),
  server: {
    port: 5173,
  },
});
