// 1.40.0: подсказки под полем «Что съедено?» на маленьких экранах с открытой клавиатурой (Safari: visualViewport меньше окна).
// Сборка с BASE_PATH=/well-fed/ раздаётся на :4173 (vite preview), затем: node scripts/quick-suggest-check.mjs
// SHOTS=папка — сохранить снимки (светлая и тёмная тема).
import { chromium } from 'playwright-core';
import { thankArina } from './arina-note.mjs';

const URL = process.env.URL ?? 'http://localhost:4173/well-fed/';
const SHOTS = process.env.SHOTS;
const errors = [];
const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });

async function run({ W, H, KB, theme }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true, isMobile: true, colorScheme: theme });
  await ctx.addInitScript(() => {
    const vv = new EventTarget();
    Object.assign(vv, { width: innerWidth, height: innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
    window.__kb = (h, top = 0) => { vv.height = innerHeight - h; vv.offsetTop = top; vv.dispatchEvent(new Event('resize')); vv.dispatchEvent(new Event('scroll')); };
  });
  const page = await ctx.newPage();
  await thankArina(page);
  page.setDefaultTimeout(15000);
  const tag = `${W}×${H} ${theme}`;
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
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

  await page.getByTestId('quick-add').click();
  const sheet = page.getByRole('dialog', { name: 'Что съедено?' });
  await sheet.waitFor();
  const input = page.getByTestId('quick-text');
  await input.focus();
  await page.evaluate((kb) => window.__kb(kb), KB);
  const box = async (l) => { const b = await l.boundingBox(); return b && { top: Math.round(b.y), bottom: Math.round(b.y + b.height) }; };
  const visible = H - KB;
  const counts = {};
  for (const q of ['хле', 'хлеб', 'творог', 'скуратов капуч', 'язык']) {
    await input.fill(q);
    await page.waitForTimeout(250);
    const rows = sheet.getByTestId('suggest-product');
    counts[q] = await rows.count();
    if (!counts[q]) { errors.push(`${tag}: нет подсказок для «${q}»`); continue; }
    const i = await box(input), r = await box(rows.first());
    if (!i || i.top < 0 || i.bottom > visible) errors.push(`${tag}: поле не видно над клавиатурой (${JSON.stringify(i)}, видно до ${visible})`);
    if (!r || r.top < 0 || r.bottom > visible) errors.push(`${tag} «${q}»: первая подсказка не видна над клавиатурой (${JSON.stringify(r)}, видно до ${visible})`);
    if (q === 'хлеб') {
      const second = await box(rows.nth(1));
      log(tag, 'поле', i, 'первая', r, 'вторая', second, 'видно до', visible);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/1-hleb-${W}-${theme}.png` });
    }
  }
  log(tag, 'подсказок:', JSON.stringify(counts));
  // Фраза с количеством: подсказок нет, «Дальше» — прежний разбор
  await input.fill('2 хурмы, творог');
  await page.waitForTimeout(250);
  if (await sheet.getByTestId('quick-suggest').count()) errors.push(`${tag}: подсказки на фразе с количеством`);
  if (SHOTS && W === 375) await page.screenshot({ path: `${SHOTS}/2-phrase-${W}-${theme}.png` });
  // Касание подсказки при открытой клавиатуре: открывается карточка, в дневник ничего не попадает
  await input.fill('хурма');
  await page.waitForTimeout(250);
  await sheet.getByTestId('suggest-product').first().tap();
  const card = page.getByRole('dialog').nth(1);
  await card.waitFor();
  await page.evaluate(() => window.__kb(0));
  await page.waitForTimeout(300);
  if (SHOTS && W === 375) await page.screenshot({ path: `${SHOTS}/3-card-${W}-${theme}.png` });
  const diary = await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('well-fed');
    r.onsuccess = () => { const db = r.result; const names = [...db.objectStoreNames]; const tx = db.transaction(names[0]); const st = tx.objectStore(names[0]); const g = st.getAll(); g.onsuccess = () => res(JSON.stringify(g.result).match(/"diary":\[(.*?)\]/)?.[1] ?? ''); };
    r.onerror = () => res('?');
  }));
  if (diary && diary !== '?' && diary.trim() !== '') errors.push(`${tag}: касание подсказки записало еду: ${diary.slice(0, 80)}`);
  await card.getByRole('button', { name: 'Закрыть' }).click();
  await page.waitForTimeout(200);
  if ((await input.inputValue()) !== 'хурма') errors.push(`${tag}: текст потерялся после закрытия карточки`);
  if (!(await sheet.getByRole('button', { name: 'Выбрать из списка' }).count())) errors.push(`${tag}: нет «Выбрать из списка»`);
  await ctx.close();
}

for (const theme of ['light', 'dark']) {
  await run({ W: 320, H: 568, KB: 253, theme });
  await run({ W: 375, H: 667, KB: 260, theme });
}
await browser.close();
if (errors.length) { console.error('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('OK: подсказки видны над клавиатурой на 320 и 375, касание ничего не записывает');
