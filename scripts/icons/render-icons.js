// Render the app icon and iOS launch screens from public/icon.svg.
//   node scripts/icons/render-icons.js
// Writes public/icons/*.png and public/splash/*.png. Uses the preinstalled
// Playwright Chromium to rasterise the SVG exactly as a browser draws it.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..", "..");
const svg = fs.readFileSync(path.join(root, "public/icon.svg"), "utf8");
const dataUrl = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
const BG = "#F7F8FA";

// [file, size, scale of the artwork inside the square]
const ICONS = [
  ["icons/apple-touch-icon.png", 180, 1],
  ["icons/icon-192.png", 192, 1],
  ["icons/icon-512.png", 512, 1],
  // Maskable: platforms may crop to a circle, so keep the art in the inner 80%.
  ["icons/icon-maskable-512.png", 512, 0.78],
];

// iPhone launch screens: [file, width, height] in device pixels.
const SPLASH = [
  ["splash/iphone-1290x2796.png", 1290, 2796],
  ["splash/iphone-1179x2556.png", 1179, 2556],
  ["splash/iphone-1284x2778.png", 1284, 2778],
  ["splash/iphone-1170x2532.png", 1170, 2532],
  ["splash/iphone-1125x2436.png", 1125, 2436],
  ["splash/iphone-828x1792.png", 828, 1792],
  ["splash/iphone-750x1334.png", 750, 1334],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const dir of ["public/icons", "public/splash"]) fs.mkdirSync(path.join(root, dir), { recursive: true });

  for (const [file, size, scale] of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    const art = Math.round(size * scale);
    await page.setContent(
      `<body style="margin:0;background:${BG};display:grid;place-items:center;width:${size}px;height:${size}px">` +
        `<img src="${dataUrl}" width="${art}" height="${art}"></body>`,
    );
    await page.waitForTimeout(50);
    await page.screenshot({ path: path.join(root, "public", file) });
  }

  for (const [file, w, h] of SPLASH) {
    await page.setViewportSize({ width: w, height: h });
    // The icon at about a fifth of the width, without its square ground, so it
    // sits on the screen the way the app's first frame will.
    const art = Math.round(w * 0.22);
    await page.setContent(
      `<body style="margin:0;background:${BG};display:grid;place-items:center;width:${w}px;height:${h}px">` +
        `<img src="${dataUrl}" width="${art}" height="${art}" style="border-radius:${Math.round(art * 0.225)}px"></body>`,
    );
    await page.waitForTimeout(50);
    await page.screenshot({ path: path.join(root, "public", file) });
  }
  await browser.close();
  for (const [file] of [...ICONS, ...SPLASH]) {
    console.log(file, Math.round(fs.statSync(path.join(root, "public", file)).size / 1024) + " KB");
  }
})();
