// Браузерная проверка: клавиатура iOS в окнах с поиском (регрессия 1.21.3) и в «Магазине» (меню и корзина над клавиатурой).
// Два режима: Safari (layout viewport не меняется) и приложение на экране «Домой» (окно укорачивается).
// В iOS клавиатура уменьшает только visual viewport; layout viewport (и position: fixed; bottom: 0) остаётся прежним.
// Здесь visualViewport подменяется так, как его видит Safari с клавиатурой 336 px, и проверяется,
// что поле поиска и первые результаты окна «Отметить съеденное» видны над клавиатурой.
import { chromium } from 'playwright-core';
import { thankArina } from './arina-note.mjs';

const URL = process.env.URL ?? 'http://localhost:4173/well-fed/';
const W = 390, H = 844, KB = 336;
const errors = [];
const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ru-RU', hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  // Поддельный visualViewport: ведёт себя как в Safari (layout viewport не меняется)
  const vv = new EventTarget();
  Object.assign(vv, { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
  window.__kb = (h, top = 0) => { vv.height = innerHeight - h; vv.offsetTop = top; vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll')); };
});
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

// 1.25.0: «Отметить» в «Сегодня» заменён общей «+» внизу; список — через «Выбрать из списка»
await page.getByTestId('quick-add').click();
await page.getByRole('button', { name: 'Выбрать из списка' }).click();
const sheet = page.getByRole('dialog', { name: 'Отметить съеденное' });
await sheet.waitFor();
const input = sheet.getByRole('searchbox');
await input.focus();
await page.evaluate((kb) => window.__kb(kb), KB);
await input.fill('суп');
await page.waitForTimeout(300);
const visibleTop = 0, visibleBottom = H - KB;
const box = async (l) => { const b = await l.boundingBox(); return b && { top: Math.round(b.y), bottom: Math.round(b.y + b.height) }; };
const s = await box(sheet), i = await box(input), r = await box(sheet.locator('.product').first());
log('клавиатура', KB, 'px: окно', s, 'поле', i, 'первый результат', r, 'видно до', visibleBottom);
if (!s || s.bottom > visibleBottom + 1) errors.push(`низ окна ${s?.bottom} ниже клавиатуры (${visibleBottom})`);
if (!i || i.top < visibleTop || i.bottom > visibleBottom) errors.push('поле поиска не видно над клавиатурой');
if (!r || r.top < visibleTop || r.bottom > visibleBottom) errors.push('первый результат не виден над клавиатурой');
if (await sheet.getByRole('button', { name: 'Еда в ресторане' }).count()) errors.push('при вводе запроса лишние кнопки не скрыты');

// Список прокручивается внутри окна, поле остаётся на месте
const body = sheet.locator('.sheet-body');
const scrollable = await body.evaluate((el) => el.scrollHeight > el.clientHeight);
if (scrollable) {
  await body.evaluate((el) => { el.scrollTop = 400; });
  await page.waitForTimeout(100);
  const i2 = await box(input);
  log('после прокрутки списка поле', i2);
  if (!i2 || Math.abs(i2.top - i.top) > 2) errors.push('поле поиска уехало при прокрутке результатов');
  await body.evaluate((el) => { el.scrollTop = 0; });
}

// Выбор результата при открытой клавиатуре
await sheet.locator('.product button.grow').first().click();
await page.getByRole('dialog').nth(1).waitFor();
await page.getByRole('dialog').nth(1).getByRole('button', { name: 'Закрыть' }).click();

// Клавиатура закрыта: обычная раскладка, запрос и результаты сохранены
await page.evaluate(() => window.__kb(0));
await page.waitForTimeout(300);
const s2 = await box(sheet);
log('без клавиатуры: окно', s2);
if (!s2 || Math.abs(s2.bottom - H) > 1) errors.push(`без клавиатуры окно не у нижнего края (${s2?.bottom})`);
if ((await input.inputValue()) !== 'суп') errors.push('запрос потерялся');
if (!(await sheet.locator('.product').count())) errors.push('результаты потерялись');

// Safari прокрутил видимую область, чтобы показать поле (offsetTop > 0)
await page.evaluate((kb) => window.__kb(kb, 120), KB);
await page.waitForTimeout(200);
const s3 = await box(sheet);
log('offsetTop 120: окно', s3, 'ожидаемый низ', 120 + H - KB);
if (!s3 || Math.abs(s3.bottom - (120 + H - KB)) > 1) errors.push('при сдвиге видимой области окно не у края клавиатуры');

// Закрыть окно и снять фокус
await page.keyboard.press('Escape');
await sheet.waitFor({ state: 'detached' });
await page.evaluate(() => { document.activeElement?.blur?.(); window.__kb(0); });

// ── «Магазин»: меню и кнопка корзины не должны вставать над клавиатурой ──
await page.getByRole('button', { name: 'Магазин', exact: true }).click();
const search = page.getByRole('searchbox').first();
await search.fill('сэндвич лосос');
await page.getByRole('button', { name: /Добавить .* в корзину/ }).first().click();
await search.fill('');
await page.evaluate(() => document.activeElement?.blur?.());
await page.waitForTimeout(200);
const nav = page.locator('nav.nav');
const basket = page.getByTestId('basket-button');
if (!(await nav.isVisible()) || !(await basket.isVisible())) errors.push('без клавиатуры нет меню или кнопки корзины');
const scrollBefore = await page.evaluate(() => scrollY);

const shopCheck = async (mode) => {
  await search.focus();
  if (mode === 'safari') await page.evaluate((kb) => window.__kb(kb), KB);
  else { await page.setViewportSize({ width: W, height: H - KB }); await page.evaluate(() => window.__kb(0)); }
  await search.fill('суп');
  await page.waitForTimeout(300);
  const navShown = await nav.isVisible(), basketShown = await basket.isVisible();
  const sb = await box(search), first = await box(page.locator('.product').first());
  const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.app')).paddingBottom));
  log(`${mode}: меню ${navShown ? 'видно' : 'скрыто'}, корзина ${basketShown ? 'видна' : 'скрыта'}, отступ снизу ${pad}px, поле`, sb, 'первый результат', first);
  if (navShown) errors.push(`${mode}: меню видно при открытой клавиатуре`);
  if (basketShown) errors.push(`${mode}: кнопка корзины видна при открытой клавиатуре`);
  if (pad > 20) errors.push(`${mode}: внизу остаётся пустое место под меню (${pad}px)`);
  if (!sb || sb.top < 0 || sb.bottom > H - KB) errors.push(`${mode}: поле поиска не видно над клавиатурой`);
  // клавиатура закрыта
  await page.evaluate(() => document.activeElement?.blur?.());
  if (mode === 'safari') await page.evaluate(() => window.__kb(0));
  else { await page.setViewportSize({ width: W, height: H }); await page.evaluate(() => window.__kb(0)); }
  await page.waitForTimeout(200);
  if (!(await nav.isVisible()) || !(await basket.isVisible())) errors.push(`${mode}: после закрытия клавиатуры меню или корзина не вернулись`);
  if ((await search.inputValue()) !== 'суп') errors.push(`${mode}: запрос потерялся`);
  if (!(await basket.textContent())?.includes('1 товар')) errors.push(`${mode}: корзина изменилась`);
  await search.fill('');
  await page.evaluate(() => document.activeElement?.blur?.());
};
await shopCheck('safari');      // Safari: клавиатура накрывает низ, окно не меняется
await shopCheck('pwa');         // приложение на экране «Домой»: окно укорачивается
// Крестик «×»: касание очищает запрос, фокус (клавиатура) остаётся в поле, крестик справа внутри поля
await search.focus();
await search.fill('суп');
const clear = page.getByRole('button', { name: 'Очистить поиск' }).first();
const cb = await clear.boundingBox(), fb = await search.boundingBox();
if (!cb || !fb || cb.x + cb.width > fb.x + fb.width + 1 || cb.x < fb.x + fb.width - 60 || cb.width < 40 || cb.height < 40) errors.push('крестик не у правого края поля или зона касания меньше 40 px');
await clear.tap();
await page.waitForTimeout(150);
const cleared = await search.inputValue();
const focused = await search.evaluate((el) => document.activeElement === el);
log('крестик: поле', JSON.stringify(cleared), 'фокус в поле', focused, 'крестик скрыт', !(await clear.count()));
if (cleared !== '' || !focused || await clear.count()) errors.push('крестик: запрос не очищен, фокус потерян или крестик не скрылся');
if (!(await basket.textContent())?.includes('1 товар')) errors.push('крестик изменил корзину');
await page.evaluate(() => document.activeElement?.blur?.());
await page.waitForTimeout(100);

const scrollAfter = await page.evaluate(() => scrollY);
if (Math.abs(scrollAfter - scrollBefore) > 2) errors.push(`прокрутка страницы изменилась: ${scrollBefore} → ${scrollAfter}`);

// Окно с кнопкой подтверждения при вводе остаётся доступным: корзина открыта, кнопка «Куплено» на месте после ввода
await basket.click();
const cart = page.getByRole('dialog').first();
await cart.waitFor();
if (!(await cart.locator('.sheet-foot').isVisible())) errors.push('в корзине нет закреплённой кнопки');

await browser.close();
if (errors.length) { console.error('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('Клавиатура: окна с поиском, меню и корзина — OK');
