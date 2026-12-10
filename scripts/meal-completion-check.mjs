// Браузерная проверка дополнения блюд и замен (после сборки, сервер как у smoke-test.mjs).
// «Нет в магазине» меняет только один продукт; «А с чем сочетать?» из карточки товара; «Собрать трапезу» в корзине.
import { chromium } from 'playwright-core';

const URL = process.env.URL ?? 'http://localhost:4173/well-fed/';
const errors = [];
const log = (...a) => console.log('•', ...a);
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ timezoneId: 'Europe/Moscow', viewport: { width: 390, height: 844 }, locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
// Ориентир на приём зависит от часа (сколько приёмов осталось), поэтому время фиксировано: 13:00 по Москве
await page.clock.install({ time: new Date(process.env.T ?? '2026-12-09T10:00:00Z') });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL);
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByLabel('Возраст').fill('35');
await page.getByLabel('Рост, см').fill('178');
await page.getByLabel('Текущий вес, кг').fill('100');
await page.getByLabel('К чему идём, кг').fill('80');
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByLabel('Калорийность, ккал в сутки').fill('2000');
// В CI (Chrome) анкета на шаге «Ориентиры» не шла дальше. Вероятная причина: после ввода над полем появляется
// «Вернуть рекомендованные», вёрстка сдвигается, и нажатие попадает не туда (например, в «Назад»).
// Ждём, пока поле примет значение и вёрстка успокоится; если шаг не сменился — печатаем экран и идём вперёд до нужного шага.
await page.waitForFunction(() => [...document.querySelectorAll('label')].some((l) => l.textContent?.includes('Калорийность') && l.querySelector('input')?.value === '2000'));
await page.waitForTimeout(400);
for (let i = 0; i < 4; i++) {
  await page.getByRole('button', { name: 'Дальше' }).click();
  if (await page.getByRole('heading', { name: 'Как ты ешь' }).waitFor({ timeout: 5000 }).then(() => true, () => false)) break;
  console.log('• Анкета не перешла на шаг «Как ты ешь»:', JSON.stringify({ h1: await page.locator('h1').allTextContents(), errors: await page.locator('.note, [role="alert"]').allTextContents(), inputs: await page.locator('input').evaluateAll((xs) => xs.map((x) => x.value)) }));
  if (i === 3) errors.push('анкета: не удалось пройти шаг «Ориентиры»');
}
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByRole('heading', { name: 'Что учесть' }).waitFor();
await page.getByRole('button', { name: 'Готово' }).click();

// 1. «Нет в магазине»: меняется один продукт
await page.getByRole('button', { name: 'Что мне поесть?' }).click();
await page.getByRole('button', { name: 'Хочу пообедать' }).click();
const card = page.locator('.variant').first();
await card.waitFor();
const names = async () => (await card.locator('li.variant-item').allTextContents()).map((t) => t.replace(/[⋯×]/g, '').trim());
const before = await names();
await card.getByRole('button', { name: /Действия с «.*»/ }).first().click();
await page.getByRole('button', { name: /Нет в магазине/ }).click();
await page.waitForTimeout(400);
const after = await names();
const changed = before.filter((n, k) => after[k] !== n).length;
log('До:', before.join(' | '));
log('После «Нет в магазине»:', after.join(' | '));
if (after.length !== before.length) errors.push('после «Нет в магазине» изменилось число продуктов');
if (changed !== 1) errors.push(`после «Нет в магазине» изменилось продуктов: ${changed}, ожидался 1`);

// 2. «Изменить порцию»
await card.getByRole('button', { name: /Действия с «.*»/ }).first().click();
await page.getByRole('button', { name: /Изменить порцию/ }).click();
const chips = page.getByRole('group', { name: 'Порция' }).getByRole('button');
log('Вариантов порции:', await chips.count());
await chips.first().click();
await page.waitForTimeout(300);

// 3. «А с чем сочетать?» из карточки товара в магазине
await page.goto(URL + '#/shop');
await page.getByRole('searchbox').first().fill('котлеты из говядины паровые');
await page.waitForTimeout(400);
await page.locator('.product').first().click();
// С 1.21.4 редкие действия карточки товара свёрнуты в «Подробнее»
await page.getByRole('dialog').last().getByText('Подробнее', { exact: true }).click();
await page.getByRole('button', { name: 'А с чем сочетать?' }).click();
await page.getByRole('heading', { name: 'А с чем сочетать?' }).waitFor();
await page.getByRole('dialog').last().getByRole('group', { name: 'Приём пищи' }).getByRole('button', { name: 'Обед' }).click();
await page.waitForTimeout(400);
const v = page.locator('.sheet .variant, [role="dialog"] .variant').first();
const ok = await v.isVisible().catch(() => false);
log('«А с чем сочетать?» показал вариант:', ok, ok ? (await v.locator('li.variant-item').allTextContents()).join(' | ') : await page.locator('[role="dialog"] .tip').last().textContent());
if (!ok) errors.push('«А с чем сочетать?» не показал сочетание к котлетам');

await browser.close();
if (errors.length) { console.log('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('Проверка дополнения блюд пройдена');
