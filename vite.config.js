import { defineConfig, lazyPlugins } from "vite-plus";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import { parse } from "yaml";
import { VitePWA } from "vite-plugin-pwa";
import { validateHomeAssistantSpec } from "./src/data/validateHomeAssistantSpec.js";

/* Import *.yaml files as JS objects. Replaces @modyfi/vite-plugin-yaml,
   which pins a js-yaml release with open security advisories — the `yaml`
   package has none and this is all the plugin did for us. */
const yamlImport = () => ({
  name: "yaml-import",
  transform(src, id) {
    const cleanId = id.split("?")[0];
    if (!/\.ya?ml$/.test(cleanId)) return null;

    let parsed;
    try {
      parsed = parse(src);
    } catch (error) {
      const filename = cleanId.split(/[\\/]/).pop();
      throw new Error(`${filename}: YAML parse error: ${error.message}`, { cause: error });
    }
    if (cleanId.replaceAll("\\", "/").includes("/home-assistant/")) {
      validateHomeAssistantSpec(parsed, cleanId);
    }
    return { code: `export default ${JSON.stringify(parsed)};`, map: null };
  },
});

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
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-conditional-empty-object-spread": "error",
      "anti-slop/no-known-value-widening": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-object-parameters": "error",
      "anti-slop/no-reflect-apply": "error",
      "anti-slop/no-reflect-get": "error",
      "anti-slop/no-runtime-typeof": "error",
      "anti-slop/no-shape-in-symbol-names": "error",
      "anti-slop/no-unknown-parameters": "error",
      "anti-slop/no-unknown-returns": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-unsafe-dictionary-type": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/require-safety-comment-for-type-assertion": "error",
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
        name: "anti-slop",
        specifier: "./tools/oxlint/anti-slop/index.ts",
      },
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
    yamlImport(),
    VitePWA({
      registerType: "prompt",
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,jpg,svg,ico,woff2}"],
        globIgnores: [
          // hls.js is lazy-loaded only when a camera stream opens, and streams
          // need the network anyway — don't make every install pre-download it
          "**/hls*.js",
          // text fonts for scripts the app's own text never uses; a browser
          // still fetches one on demand (say, for a track title)
          "**/*-latin-ext-*.woff2",
          "**/*-vietnamese-*.woff2",
        ],
      },
      manifest: {
        name: "Smart Home Dashboard",
        short_name: "Home",
        description: "Sleek mobile-first smart-home control panel.",
        theme_color: "#fffdfa",
        background_color: "#fffdfa",
        display: "standalone",
        orientation: "portrait",
        // rendered from public/icon.svg / icon-maskable.svg; the maskable
        // one keeps the artwork inside Android's safe zone, so it is listed
        // separately rather than as "any maskable"
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        ],
      },
    }),
  ]),
  build: {
    // hls.js is a ~573 kB lazy chunk loaded only for camera streams and is
    // excluded from the PWA precache above; keep the warning threshold tight.
    chunkSizeWarningLimit: 580,
  },
  server: {
    port: 5173,
  },
});
