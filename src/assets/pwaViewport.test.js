import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const stylesheet = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const viteConfig = readFileSync(new URL("../../vite.config.js", import.meta.url), "utf8");
const appEntrypoint = readFileSync(new URL("../main.js", import.meta.url), "utf8");

describe("installed PWA viewport sizing", () => {
  it("uses 100vh only for standalone launches while retaining dynamic browser sizing", () => {
    expect(stylesheet).toMatch(/--app-shell-height:\s*100dvh/);
    expect(stylesheet).toMatch(
      /@media\s*\(display-mode:\s*standalone\)\s*\{\s*:root\s*\{\s*--app-shell-height:\s*100vh/,
    );
    expect(stylesheet).toMatch(/height:\s*var\(--app-shell-height\)/);
  });

  it("leaves pinch zoom available", () => {
    const page = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    expect(page).not.toMatch(/user-scalable|maximum-scale/);
    expect(appEntrypoint).not.toMatch(/gesturestart/);
  });

  it("offers new deploys through a prompt instead of reloading mid-task", () => {
    expect(viteConfig).toMatch(/registerType:\s*"prompt"/);
    expect(viteConfig).not.toMatch(/injectRegister\s*:/);
    expect(appEntrypoint).toMatch(/from\s+"virtual:pwa-register"/);
    expect(appEntrypoint).toMatch(/immediate:\s*true/);
    expect(appEntrypoint).toMatch(/onNeedRefresh:/);
  });
});
