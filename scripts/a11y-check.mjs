// Автоматическая проверка доступности (axe-core, правила WCAG 2.0/2.1/2.2 A и AA) на основных экранах в обеих темах.
// Запуск: собрать и раздать как для smoke-test.mjs, затем node scripts/a11y-check.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';

const APP = process.env.URL ?? 'http://localhost:4173/well-fed/';
const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const found = new Map();

async function audit(page, label) {
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: axe }).catch(() => {});
  const r = await page.evaluate(async (tags) => {
    const res = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' :: ' + (n.failureSummary ?? '').split('\n').slice(1, 2).join('')) , count: v.nodes.length }));
  }, TAGS);
  for (const v of r) {
    const k = v.id;
    const prev = found.get(k) ?? { ...v, screens: [] };
    prev.screens.push(`${label} (${v.count})`);
    found.set(k, prev);
  }
  console.log(`• ${label}: нарушений ${r.length}`);
}

for (const scheme of ['dark', 'light']) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, locale: 'ru-RU', hasTouch: true, isMobile: true, bypassCSP: true });
  const page = await ctx.newPage();
  // 16:30 без записей: на главном появляется вопрос «Сегодня уже была еда?» — проверяем и его
  await page.clock.setFixedTime(new Date('2026-12-08T16:30:00'));
  await page.goto(APP);
  await audit(page, `${scheme}: приветствие`);
  await page.getByRole('button', { name: 'Дальше' }).click();
  await audit(page, `${scheme}: анкета`);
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
  await audit(page, `${scheme}: Сегодня`);
  if (!(await page.locator('[data-card="ask-ate"]').count())) console.log('• предупреждение: карточки «Сегодня уже была еда?» нет');
  else { await page.getByRole('button', { name: 'Ещё нет' }).click(); await audit(page, `${scheme}: Сегодня, карточка «Ещё не ел»`); }
  await page.getByRole('button', { name: 'Что мне поесть?' }).click();
  await page.getByRole('button', { name: 'Хочу пообедать' }).click();
  await page.locator('.variant').first().waitFor();
  await audit(page, `${scheme}: Что поесть`);
  for (const [tab, name] of [['shop', 'Магазин'], ['fridge', 'Холодильник'], ['plan', 'Рацион'], ['progress', 'Прогресс']]) {
    await page.goto(APP + '#/' + tab);
    await page.waitForTimeout(300);
    await audit(page, `${scheme}: ${name}`);
  }
  // Окна (листы)
  await page.goto(APP + '#/shop'); await page.waitForTimeout(300);
  if (await page.locator('.product').first().isVisible().catch(() => false)) {
    // купить на потом, чтобы проверить действия холодильника
    await page.locator('.product').first().click();
    await page.getByRole('button', { name: 'Куплено, на потом', exact: true }).click().catch(() => {});
    await page.goto(APP + '#/fridge'); await page.waitForTimeout(300);
    const more = page.getByRole('button', { name: /^Ещё действия:/ }).first();
    if (await more.isVisible().catch(() => false)) { await more.click(); await audit(page, `${scheme}: Холодильник, действия`); await page.keyboard.press('Escape'); }
    await page.goto(APP + '#/shop'); await page.waitForTimeout(300);
    await page.locator('.product').first().click();
    await page.locator('.sheet').waitFor();
    await audit(page, `${scheme}: карточка товара`);
    await page.keyboard.press('Escape');
  }
  await page.goto(APP + '#/today/restaurant'); await page.waitForTimeout(400);
  if (await page.locator('.sheet').isVisible().catch(() => false)) {
    await audit(page, `${scheme}: Я в кафе`);
    const sk = page.getByRole('button', { name: /^Skuratov/ }).first();
    await audit(page, `${scheme}: список заведений`);
    const back = () => page.getByRole('button', { name: '← Все заведения' }).click();
    if (await sk.isVisible().catch(() => false)) { await sk.click(); await audit(page, `${scheme}: Skuratov`); await back(); }
    await page.getByRole('button', { name: /^Вкусно — и точка/ }).click();
    await page.getByRole('button', { name: 'Помоги выбрать' }).click();
    await page.locator('.sheet article.card').first().waitFor().catch(() => {});
    await audit(page, `${scheme}: Вкусно — и точка, подбор`);
    await page.locator('.sheet .item-row').first().click();
    await page.getByRole('button', { name: 'В трапезу' }).click();
    await page.getByRole('button', { name: /^Собрать трапезу/ }).click();
    await audit(page, `${scheme}: Вкусно — и точка, трапеза`);
    await page.keyboard.press('Escape');
    await back();
    await page.getByRole('button', { name: /^Братья Караваевы/ }).click();
    await audit(page, `${scheme}: Братья Караваевы`);
    await back();
    await page.getByRole('button', { name: 'Другое заведение' }).click();
    await audit(page, `${scheme}: Другое заведение`);
    await page.keyboard.press('Escape');
  }
  await page.goto(APP + '#/progress'); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Настройки' }).first().click().catch(() => {});
  await audit(page, `${scheme}: Настройки`);
  await browser.close();
}

console.log('\nИТОГО правил с нарушениями:', found.size);
for (const v of found.values()) console.log(`\n[${v.impact}] ${v.id}: ${v.help}\n  экраны: ${v.screens.join(', ')}\n  ${v.nodes.join('\n  ')}`);
if (found.size) process.exit(1);
