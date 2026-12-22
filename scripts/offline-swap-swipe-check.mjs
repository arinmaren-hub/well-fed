// Браузерная проверка (после сборки, сервер как у smoke-test.mjs):
// 1) без сети: «Нет в магазине» и «Хочу другое» меняют один продукт, варианты без сети строятся;
// 2) без сети: «В список покупок» → свайп справа налево убирает строку, после перезагрузки строки нет.
import { chromium } from 'playwright-core';
import { thankArina } from './arina-note.mjs';

const URL = process.env.URL ?? 'http://localhost:4173/well-fed/';
const errors = [];
const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
await thankArina(page);
page.setDefaultTimeout(15000);
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL);
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByLabel('Возраст').fill('35');
await page.getByLabel('Рост, см').fill('178');
await page.getByLabel('Текущий вес, кг').fill('100');
await page.getByLabel('К чему идём, кг').fill('80');
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByLabel('Калорийность, ккал в сутки').fill('2000');
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByRole('button', { name: 'Готово' }).click();
await page.getByText('Что мне поесть?').first().waitFor();
await page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise((s) => setTimeout(s, 250)); });
await page.reload(); await page.getByText('Что мне поесть?').first().waitFor();

await ctx.setOffline(true);
await page.reload();
await page.getByRole('button', { name: 'Что мне поесть?' }).click();
await page.getByRole('button', { name: 'Хочу пообедать' }).click();
const card = page.locator('.variant').first();
await card.waitFor();
const names = async () => (await card.locator('li.variant-item').allTextContents()).map((t) => t.replace(/[⋯×]/g, '').trim());
for (const action of [/Нет в магазине/, /Хочу другое/]) {
  const before = await names();
  await card.getByRole('button', { name: /Действия с «.*»/ }).first().click();
  await page.getByRole('button', { name: action }).click();
  await page.waitForTimeout(400);
  const after = await names();
  const changed = before.filter((n, k) => after[k] !== n).length;
  log(`Без сети «${action.source}»:`, before[0], '→', after[0], `(изменено ${changed} из ${before.length})`);
  if (after.length !== before.length || changed !== 1) errors.push(`без сети «${action.source}»: изменено ${changed}, ожидался 1`);
}

// Список покупок без сети: добавить вариант, убрать свайпом
await card.getByRole('button', { name: 'В список покупок' }).click();
await page.waitForTimeout(400);
await page.goto(URL + '#/shop').catch(() => {});
await page.reload();
await page.getByText('Список покупок').first().click();
const rows = page.locator('[data-testid="swipe-row"]');
await rows.first().waitFor();
const n0 = await rows.count();
const name = (await rows.first().locator('.swipe-content').textContent()).trim();
const box = await rows.first().boundingBox();
const y = box.y + box.height / 2;
const cdp = await ctx.newCDPSession(page);
const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
// справа налево, как в iOS
const right = Math.round(box.x + box.width - 20);
await touch('touchStart', right);
for (let x = right - 20; x >= right - 300; x -= 20) { await touch('touchMove', x); await page.waitForTimeout(16); }
await touch('touchEnd', right - 300);
await page.waitForTimeout(600);
const n1 = await rows.count();
log('Список покупок без сети, строк:', n0, '→', n1, `(убрано «${name.slice(0, 40)}»)`);
if (n1 !== n0 - 1) errors.push('свайп не убрал строку без сети');
await page.reload();
await page.getByText('Список покупок').first().click().catch(() => {});
await page.waitForTimeout(500);
const n2 = await rows.count();
log('После перезагрузки без сети, строк:', n2);
if (n2 !== n1) errors.push('после перезагрузки удалённая строка вернулась');

await browser.close();
if (errors.length) { console.log('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('Проверка без сети (замены, список покупок) пройдена');
