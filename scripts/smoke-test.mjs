// Сквозная проверка в настоящем браузере (Google Chrome через playwright-core).
// 1) npm run build с BASE_PATH=/well-fed/  2) раздать dist как /well-fed/ на порту 4173  3) node scripts/smoke-test.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL = process.env.URL ?? 'http://localhost:4173/well-fed/';
const OUT = process.env.OUT ?? 'smoke-screens';
mkdirSync(OUT, { recursive: true });
const errors = [];
const log = (...a) => console.log('•', ...a);

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'ru-RU', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
// Пасхалка от Арины висит до «Спасибо» (в назначенные дни — без сладкого): нажимаем, как человек, если она загородила кнопки.
await page.addLocatorHandler(page.locator('.arina-note'), async (n) => { await n.getByRole('button', { name: 'Спасибо' }).click(); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = async (n) => { await page.waitForTimeout(450); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: false }); };

await page.goto(URL, { waitUntil: 'commit' });
const earlyBg = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
log('Фон до загрузки приложения (тёмная система):', earlyBg);
if (earlyBg !== 'rgb(23, 34, 29)') errors.push('Белая вспышка: фон до загрузки ' + earlyBg);

await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByLabel('Возраст').fill('35');
await page.getByLabel('Рост, см').fill('178');
await page.getByLabel('Текущий вес, кг').fill('100');
await page.getByLabel('К чему идём, кг').fill('80');
await page.getByRole('button', { name: 'Дальше' }).click();
await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.closest('label')?.textContent?.includes('Калорийность') && i.value), null, { timeout: 5000 }).catch(() => {});
const autoKcal = await page.getByLabel('Калорийность, ккал в сутки').inputValue();
log('Калорийность подставилась сама:', autoKcal);
if (!autoKcal) errors.push('Цели не подставились автоматически');
await page.getByLabel('Калорийность, ккал в сутки').fill('2000');
await shot('01-onboarding-targets-dark');
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByRole('button', { name: 'Дальше' }).click();
await page.getByRole('button', { name: 'Готово' }).click();
await page.getByText('Что мне поесть?').first().waitFor();
await shot('02-today-dark');
log('Онбординг пройден');

await page.getByRole('button', { name: 'Что мне поесть?' }).click();
await page.getByRole('button', { name: 'Хочу пообедать' }).click();
await page.locator('.variant').first().waitFor();
const variants = await page.locator('.variant').count();
if (variants !== 1) errors.push('сначала должен показываться один лучший вариант');
await page.getByRole('button', { name: /^Ещё варианты/ }).click();
log('Вариантов на обед: сначала', variants, ', после «Ещё варианты»', await page.locator('.variant').count());
await page.getByRole('button', { name: 'Куплю в магазине' }).click();
await page.locator('.variant').first().waitFor();
log('Источник «Куплю в магазине»: вариантов', await page.locator('.variant').count());
await shot('03-what-to-eat-dark');
await page.getByRole('button', { name: 'А что ещё?' }).first().click();
await page.getByRole('button', { name: 'Добавить в любимое' }).first().click();
const favFill = await page.locator('.fav-btn.on svg').first().getAttribute('fill');
log('Сердечко после добавления в избранное:', favFill);
if (favFill !== 'currentColor') errors.push('сердечко не заполнилось');
const before = await page.locator('.variant').first().locator('li.variant-item').count();
if (before > 1) { await page.getByRole('button', { name: /Действия с «.*»/ }).first().click(); await page.getByRole('button', { name: /Нет в магазине|Нет в наличии/ }).first().waitFor(); await page.getByRole('button', { name: /Убрать «.*» из варианта/ }).first().click(); const after = await page.locator('.variant').first().locator('li.variant-item').count(); log('Убрать продукт из варианта:', before, '→', after); if (after !== before - 1) errors.push('крестик не убрал продукт'); }
await page.getByRole('button', { name: 'Ещё…' }).first().click();
await page.getByText('Хочу другое', { exact: true }).waitFor();
await shot('03b-more-actions-dark');
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
await page.getByRole('button', { name: 'Съедено', exact: true }).first().click();
log('Вариант выбран и записан');

// «Я в кафе» с главного: после закрытия возвращаемся на «Сегодня», а не в магазин
await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
// Только что поел: на главном нет пищевой карточки, цифры и кнопки на месте
const foodCard = await page.locator('[data-card]').count();
log('Главный после еды: карточек', foodCard);
if (foodCard) errors.push('после записи еды на главном снова предлагается еда');
if (!(await page.getByText('ккал осталось').or(page.getByText('ккал сверх плана')).first().isVisible())) errors.push('на главном пропали цифры дня');
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.locator('.sheet').waitFor();
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
const backHome = await page.getByText('Что мне поесть?').first().isVisible();
const inShop = (await page.evaluate(() => location.hash)).startsWith('#/shop');
log('Закрыл «Я в кафе» → на главном:', backHome && !inShop);
if (!backHome || inShop) errors.push('после «Я в кафе» открывается магазин вместо главного');
await page.getByRole('button', { name: 'Магазин', exact: true }).click();
await page.getByRole('button', { name: /Мой список покупок/ }).click();
await page.getByRole('heading', { name: 'Список покупок' }).waitFor();
log('Список покупок открывается из «Магазина»');
await shot('04a-shop-list-dark');
await page.keyboard.press('Escape');
await page.getByRole('searchbox').fill('сэндвич лосос');
await page.getByRole('button', { name: /Добавить .* в корзину/ }).first().click();
await page.getByRole('button', { name: 'Холодильник', exact: true }).click();
await page.getByRole('button', { name: 'Магазин', exact: true }).click();
const kept = await page.getByTestId('basket-button').waitFor({ timeout: 4000 }).then(() => 1, () => 0);
log('Корзина сохранилась после перехода в холодильник:', kept > 0);
if (!kept) errors.push('корзина пропала после перехода между экранами');
await page.getByRole('searchbox').fill('сэндвич лосос');
await page.getByTestId('basket-button').click();
// по умолчанию корзина — обычная покупка; подсказки к приёму пищи — в режиме «На один приём пищи»
await page.getByRole('button', { name: 'На один приём пищи' }).click();
await page.getByText('Что можно сделать').waitFor();
await shot('04-cart-analysis-dark');
const sugg = await page.locator('.sheet .card b').allTextContents();
log('Подсказки к сэндвичу:', sugg.join(' | '));
await page.locator('.sheet .card button').first().click();
await page.getByRole('button', { name: 'Куплено, в холодильник', exact: true }).click();
log('Корзина отмечена как купленная');

await page.getByRole('button', { name: 'Холодильник' }).click();
await page.locator('.product').first().waitFor();
const fridgeCount = await page.locator('.product').count();
log('Позиций в холодильнике:', fridgeCount);
await page.getByRole('button', { name: 'Съедено', exact: true }).first().click();
await page.getByRole('button', { name: /Съедена половина|Съедено всё/ }).first().click();
await shot('05-fridge-dark');

await page.getByRole('button', { name: 'Рацион' }).click();
await page.getByRole('button', { name: '3 дня' }).click();
await page.getByRole('button', { name: /Составить/ }).click();
await page.locator('.card b', { hasText: 'Ужин' }).first().waitFor();
await shot('06-plan-dark');
await page.getByRole('button', { name: 'Хочу другое' }).first().click();
// «Поем вне дома»: продукты приёма уходят из покупок
const needBefore = await page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('well-fed', 1); q.onsuccess = () => r(q.result); }); return await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('appdata'); q.onsuccess = () => r(q.result.plan.days[0].meals.filter((m) => m.away).length); }); });
const awayBtn = page.getByRole('button', { name: 'Поем вне дома' }).first();
if (await awayBtn.count()) {
  await awayBtn.click();
  await page.getByText(' · вне дома').first().waitFor({ timeout: 4000 }).then(() => log('Рацион: «Поем вне дома» отмечено (было', needBefore, ')')).catch(() => errors.push('«Поем вне дома» не отметилось'));
  await page.getByRole('button', { name: 'Всё же поем дома' }).first().click();
}
await page.getByRole('button', { name: /Покупки/ }).click();
await shot('07-shopping-dark');
// «Купить недостающее»: из меню рациона в корзину магазина
await page.getByRole('button', { name: 'Меню', exact: true }).click();
await page.getByRole('button', { name: /Купить недостающее/ }).click();
const cartSheet = page.getByRole('dialog');
await cartSheet.waitFor({ timeout: 4000 }).catch(() => errors.push('Корзина не открылась после «Купить недостающее»'));
await page.waitForTimeout(1200);
const cartLines = await page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('well-fed', 1); q.onsuccess = () => r(q.result); }); return await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('appdata'); q.onsuccess = () => r((q.result.cart ?? []).length); }); });
if (!cartLines) errors.push('«Купить недостающее» не положило товары в корзину');
log('Купить недостающее: позиций в корзине', cartLines);
await shot('07b-buy-missing-cart-dark');
await page.keyboard.press('Escape');
await page.getByRole('button', { name: /Закрыть/ }).first().click({ timeout: 1500 }).catch(() => {});

await page.getByRole('button', { name: 'Прогресс' }).click();
await page.getByLabel('Вес сегодня, кг').fill('99,4');
await page.locator('label', { hasText: 'Вес сегодня, кг' }).getByRole('button', { name: 'Записать' }).click();
// 1.39.0: замер талии рядом с весом
await page.getByLabel('Талия сегодня, см').fill('104,5');
await page.getByTestId('waist-card').getByRole('button', { name: 'Записать' }).click();
if (!(await page.getByTestId('waist-card').getByText(/Последний замер: 104,5 см/).isVisible())) errors.push('Замер талии не записался');
await shot('08-progress-dark');

// Светлая тема через настройки
await page.getByRole('button', { name: 'Настройки' }).click();
await page.getByRole('button', { name: 'Светлая' }).click();
await shot('09-settings-light');
await page.waitForTimeout(400);
const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
log('Фон в светлой теме:', bgLight);
await page.getByRole('button', { name: 'Сегодня' }).click();
await shot('10-today-light');
await page.getByRole('button', { name: 'Что мне поесть?' }).click();
await page.getByRole('button', { name: 'Хочу сладкого' }).click();
await page.locator('.variant').first().waitFor();
await shot('11-sweet-light');

// Сохранение после перезагрузки
await page.goto(URL);
await page.getByText('Сегодня съедено').waitFor();
const entries = await page.locator('.list-row').count();
log('Записей в дневнике после перезагрузки:', entries);
if (!entries) errors.push('Данные не сохранились после перезагрузки');
const theme = await page.evaluate(() => document.documentElement.dataset.theme);
log('Тема после перезагрузки:', theme);
if (theme !== 'light') errors.push('Тема не сохранилась');

// Работа без интернета (после регистрации service worker)
await page.evaluate(async () => { await navigator.serviceWorker.ready; });
await page.waitForTimeout(1500);
await ctx.setOffline(true);
await page.reload();
await page.getByText('Что мне поесть?').first().waitFor({ timeout: 8000 });
log('Без интернета: приложение открылось');
await page.getByRole('button', { name: 'Магазин', exact: true }).click();
await page.getByRole('searchbox').fill('лазанья');
const offlineResults = await page.locator('.product').count();
log('Поиск без интернета, результатов:', offlineResults);
await shot('12-offline-shop-light');
await page.getByRole('searchbox').fill('тефтели');
await page.getByRole('button', { name: 'Попросить добавить в каталог' }).first().click();
const wish = await page.locator('.sheet textarea').inputValue();
log('Запрос на пополнение каталога предзаполнен:', wish);
if (wish !== 'тефтели') errors.push('Запрос каталога не предзаполнен');
await shot('13-catalog-request-light');
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
// Меню заведений лежат отдельными файлами: без сети они должны открываться из кэша сервис-воркера
const cachedVenueFiles = await page.evaluate(async () => {
  let n = 0;
  for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/assets\/[^/]+\.json/.test(r.url)) n++;
  return n;
});
log('Файлов меню заведений в офлайн-кэше:', cachedVenueFiles);
if (cachedVenueFiles < 5) errors.push('Меню заведений не закэшированы для офлайна');
await page.getByRole('button', { name: 'Сегодня', exact: true }).click().catch(() => {});
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: /^Вкусно — и точка/ }).waitFor({ timeout: 8000 }).then(() => log('Без интернета: меню заведений доступны')).catch(() => errors.push('Без интернета меню заведений не открылись'));
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
await page.getByRole('button', { name: 'Магазин', exact: true }).click();
await ctx.setOffline(false);
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});

// Кафе: размер порции должен менять цифры прямо в карточке блюда
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: 'Другое заведение' }).click();
await page.getByRole('button', { name: /^Пиво/ }).click();
const cardKcal = () => page.locator('.sheet .card').first().locator('b').last().textContent();
const mid = await cardKcal();
await page.getByRole('button', { name: 'Большая', exact: true }).click();
const big = await cardKcal();
log('Порция в кафе: обычная', mid, '→ большая', big);
if (mid === big) errors.push('размер порции в кафе не меняет калорийность');
// Меню заведения (в разработке): объём и молоко меняют итог
await page.getByRole('button', { name: '← Все заведения' }).click();
await page.getByRole('button', { name: /^Skuratov Coffee/ }).click();
await page.getByRole('button', { name: 'Латте', exact: true }).click();
const total = () => page.locator('.sheet .card [aria-live]').textContent();
const t350 = await total();
await page.getByRole('button', { name: '450 мл' }).click();
const t450 = await total();
await page.getByRole('button', { name: 'овсяное', exact: true }).click();
const tOat = await total();
log('Skuratov, латте:', t350, '→ 450 мл', t450, '→ овсяное', tOat);
if (t350 === t450 || t450 === tOat) errors.push('в меню заведения объём или молоко не меняют итог');
await page.getByRole('button', { name: 'Ванильный сироп' }).click();
await shot('14-venue-skuratov-light');
await page.getByRole('button', { name: 'Выпито' }).click();
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
log('Напиток из Skuratov записан в дневник');

// «Вкусно — и точка»: подбор комбо и своё комбо с подсказками
const diaryCount = () => page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('well-fed', 1); q.onsuccess = () => r(q.result); }); return await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('appdata'); q.onsuccess = () => r(q.result.diary.length); }); });
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: /^Вкусно — и точка/ }).click();
await page.getByRole('button', { name: 'Помоги выбрать' }).click();
await page.getByRole('button', { name: 'Обед', exact: true }).click();
const vitCards = await page.locator('.sheet article.card').count();
log('ВИТ, подобранных комбо на обед:', vitCards);
if (!vitCards) errors.push('ВИТ: нет подобранных комбо');
await page.getByRole('button', { name: 'Скрыть подборку' }).click();
await page.getByRole('button', { name: 'Бургеры', exact: true }).click();
await page.locator('.sheet .item-row').first().click();
await page.getByRole('button', { name: 'В трапезу' }).click();
await page.getByRole('button', { name: 'Картофель', exact: true }).click();
await page.locator('.sheet .item-row', { hasText: /^Картофель фри/ }).first().click();
await page.getByRole('button', { name: /^двойной/ }).click();
await page.getByRole('button', { name: 'В трапезу' }).click();
// Черновик трапезы переживает закрытие окна
await page.keyboard.press('Escape');
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
await page.getByRole('button', { name: /Я в кафе/ }).click();
const draftMark = await page.getByRole('button', { name: /^Вкусно — и точка.*в трапезе 2/ }).count();
log('ВИТ: черновик после закрытия окна', draftMark ? 'сохранился' : 'потерялся');
if (!draftMark) errors.push('ВИТ: черновик «Собрать трапезу» не сохранился');
await page.getByRole('button', { name: /^Вкусно — и точка/ }).click();
await page.getByRole('button', { name: /^Собрать трапезу · 2/ }).click();
const tray = page.getByRole('dialog', { name: 'Трапеза' });
const tipText = await tray.locator('.tip').allTextContents();
log('ВИТ, подсказки к трапезе:', tipText.length, '|', tipText.map((t) => t.slice(0, 50)).join(' | '));
if (!tipText.length) errors.push('ВИТ: нет подсказок к трапезе');
const addChip = tray.locator('.tip .chip').first();
if (await addChip.count()) { await addChip.click(); log('Добавлено из подсказки, позиций в трапезе:', await tray.locator('.list-row').count()); }
await shot('15-vit-combo-light');
const beforeVit = await diaryCount();
// Окно трапезы модальное: под ним меню не прокручивается, у одинаковых позиций есть количество
const qtyRows = await tray.locator('.qty').count();
log('ВИТ: строк с количеством в трапезе', qtyRows);
if (!qtyRows) errors.push('ВИТ: в окне трапезы нет выбора количества');
await tray.getByRole('button', { name: 'Съедено', exact: true }).click();
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
await page.waitForTimeout(400);
const afterVit = await diaryCount();
log('ВИТ: записей в дневнике', beforeVit, '→', afterVit);
if (afterVit <= beforeVit) errors.push('ВИТ: комбо не записалось');

// «Братья Караваевы»: подбор ужина из нескольких блюд
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: /^Братья Караваевы/ }).click();
await page.getByRole('button', { name: 'Помоги выбрать' }).click();
await page.getByRole('button', { name: 'Ужин', exact: true }).click();
const karFirst = page.locator('.sheet article.card').first();
await karFirst.waitFor();
const karItems = await karFirst.locator('li').count();
log('Караваевы, ужин: вариантов', await page.locator('.sheet article.card').count(), ', блюд в первом', karItems);
await shot('16-karavaevy-light');
await karFirst.getByRole('button', { name: 'Съедено' }).click();
await page.locator('.sheet').waitFor({ state: 'detached' }).catch(() => {});
await page.waitForTimeout(400);
const afterKar = await diaryCount();
log('Караваевы: записей в дневнике', afterVit, '→', afterKar);
if (afterKar !== afterVit + karItems) errors.push('Караваевы: ужин записался не полностью');

// «М2 Органик Клуб»: меню открывается, у блюд примерные калории, подбор обеда есть
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: /^М2 Органик Клуб/ }).click();
await page.getByText('Сырники со сметаной').first().waitFor();
await shot('17-m2-menu-light');
await page.getByRole('button', { name: 'Помоги выбрать' }).click();
await page.getByRole('button', { name: 'Обед', exact: true }).click();
await page.locator('.sheet article.card').first().waitFor();
log('М2, обед: вариантов', await page.locator('.sheet article.card').count());
await shot('18-m2-lunch-light');
await page.goto(URL);

// Senti Menti: меню с оценками по рецепту
await page.getByRole('button', { name: /Я в кафе/ }).click();
await page.getByRole('button', { name: /^Senti Menti/ }).click();
await page.getByText('Кростини с цыплёнком и трюфелем').first().waitFor();
await shot('19-sentimenti-menu-light');
await page.getByText('Кростини с цыплёнком и трюфелем').first().click();
await page.getByText(/Оценка по типичному рецепту/).first().waitFor();
await shot('20-sentimenti-dish-light');
await page.goto(URL);

// Блюд заведений нет в «Магазине»
await page.goto(URL + '#/shop');
await page.getByRole('searchbox').first().fill('Биг Спешиал');
await page.waitForTimeout(400);
const shopHits = await page.locator('.product').count();
log('Поиск «Биг Спешиал» в магазине:', shopHits);
if (shopHits) errors.push('блюда заведения попали в «Магазин»');

// «Записала» появляется после сохранения, «Отменить» убирает ровно эту запись
await page.getByRole('button', { name: 'Сегодня', exact: true }).click();
const beforeUndo = await diaryCount();
await page.getByTestId('quick-add').click();
await page.getByRole('dialog', { name: 'Что съедено?' }).getByRole('button', { name: 'Не помню точно' }).click();
await page.getByRole('dialog', { name: 'Что съедено?' }).getByRole('button', { name: 'Обычный', exact: true }).click();
await page.getByText('Записала примерно').waitFor({ timeout: 5000 }).catch(() => errors.push('нет сообщения «Записала примерно»'));
const afterLog = await diaryCount();
await page.locator('.toast', { hasText: 'Записала примерно' }).getByRole('button', { name: 'Отменить' }).click();
await page.waitForTimeout(700);
const afterUndo = await diaryCount();
log('Запись и отмена: записей', beforeUndo, '→', afterLog, '→', afterUndo);
if (afterLog !== beforeUndo + 1 || afterUndo !== beforeUndo) errors.push('«Отменить» не вернул дневник к прежнему состоянию');

// Холодильник: «Выбросил» не попадает в дневник, «Отменить» возвращает продукт
const fridgeLen = () => page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('well-fed', 1); q.onsuccess = () => r(q.result); }); return await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('appdata'); q.onsuccess = () => r(q.result.fridge.length); }); });
await page.getByRole('button', { name: 'Холодильник', exact: true }).click();
const moreBtn = page.getByRole('button', { name: /^Ещё действия:/ }).first();
if (await moreBtn.count()) {
  const f0 = await fridgeLen(), d0 = await diaryCount();
  await moreBtn.click();
  await page.getByRole('button', { name: 'Выброшено', exact: true }).click();
  await page.locator('.toast', { hasText: 'выброшено' }).waitFor({ timeout: 5000 }).catch(() => errors.push('нет сообщения после «Выбросил»'));
  const f1 = await fridgeLen(), d1 = await diaryCount();
  await page.locator('.toast', { hasText: 'выброшено' }).getByRole('button', { name: 'Отменить' }).click();
  await page.waitForTimeout(700);
  const f2 = await fridgeLen();
  log('Холодильник: «Выбросил» и «Отменить»:', f0, '→', f1, '→', f2, '; дневник', d0, '→', d1);
  if (f1 !== f0 - 1 || f2 !== f0 || d1 !== d0) errors.push('«Выбросил» или его отмена работают неверно');
} else log('Холодильник пуст, проверку «Выбросил» пропускаю');

await browser.close();
const filtered = errors.filter((e) => !/Failed to load resource.*(favicon)/.test(e));
if (filtered.length) { console.error('ОШИБКИ:\n' + filtered.join('\n')); process.exit(1); }
console.log('Смоук-тест пройден');
