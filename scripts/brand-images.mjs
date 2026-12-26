// Regenerates the icons, social card and no-WebGL picture. Needs Playwright and a running `npm run preview`.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const out = new URL("../public/", import.meta.url).pathname;
const svg = readFileSync(out + "icon.svg", "utf8");
const browser = await chromium.launch();
await Promise.all([
  ...[["icon-180.png", 180, 0], ["icon-192.png", 192, 1], ["icon-512.png", 512, 1], ["icon-maskable.png", 512, 0]].map(async ([name, size, rounded]) => {
    const p = await browser.newPage({ viewport: { width: size, height: size } });
    const art = rounded ? svg : svg.replace('rx="13"', "");
    const pad = name.includes("maskable") ? size * 0.1 : 0;
    await p.setContent(`<body style="margin:0;background:${rounded ? "transparent" : "#fc0"}"><div style="padding:${pad}px">${art.replace("<svg", `<svg width="${size - pad * 2}" style="display:block"`)}</div>`);
    await p.screenshot({ path: out + name, omitBackground: true });
  }),
  (async () => {
    const p = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await p.goto("http://localhost:4173/");
    await p.addStyleTag({ content: ".step.first .actions,.step.first p,.top nav{display:none!important}.step h1{font-size:98px!important}.step.first{height:630px;min-height:0!important}" });
    await p.waitForSelector("canvas.on");
    await p.waitForTimeout(2500);
    await p.screenshot({ path: out + "og.png" });
  })(),
  (async () => {
    const p = await browser.newPage({ viewport: { width: 1440, height: 810 } });
    await p.goto("http://localhost:4173/");
    await p.waitForSelector("canvas.on");
    await p.addStyleTag({ content: ".top,.step{visibility:hidden}" });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: out + "hero.png", clip: { x: 640, y: 0, width: 800, height: 810 } });
  })(),
]);
await browser.close();
