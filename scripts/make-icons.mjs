// Генерация PNG-иконок из SVG через установленный Google Chrome (playwright-core, channel: chrome).
// Запуск: npm run icons
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const dir = new URL('../public/icons/', import.meta.url);
const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon.svg', 'apple-touch-icon.png', 180],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
];
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const [src, out, size] of jobs) {
  let svg = readFileSync(new URL(src, dir), 'utf8');
  // apple-touch-icon: iOS сам скругляет углы, поэтому фон без скругления
  if (out.startsWith('apple')) svg = svg.replace('rx="112" ', '');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: new URL(out, dir).pathname, omitBackground: true });
}
await browser.close();
console.log('Иконки обновлены');
