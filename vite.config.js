import { defineConfig, lazyPlugins } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import yaml from "@modyfi/vite-plugin-yaml";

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
  plugins: lazyPlugins(() => [vue(), vueJsx(), yaml()]),
  server: {
    port: 5173,
  },
});
