// Целостность каталога (1.19.5): состав, сроки годности, наличие, основа веса и проверка по полям.
// Накладывается на azbuka.json в catalog.ts; id товаров не меняются. Источники:
//  - app: официальное приложение «Азбуки вкуса», скриншоты владельца продукта 2026-12-10;
//  - site: официальная карточка av.ru (проверено 2026-12-10). Приложение и сайт, вероятно, используют одну базу,
//    поэтому совпадение значений — не независимое подтверждение. Скриншоты — не проверка физической этикетки.
// Состав записан по-русски по пересказу скриншотов; списки могли быть обрезаны (complete: false).
import type { SaleStatus, Product, VerificationField, VerificationRecord } from '../domain/types';

const APP = '2026-12-10';
const SITE = '2026-12-10';

interface Overlay {
  ingredients?: { text: string; complete: boolean };
  shelfLife?: { unopenedHours?: number; openedHours?: number; storage?: string; source: 'site' | 'app' };
  availability?: SaleStatus;
  availabilityNote?: string;
  weightBasis?: Product['weightBasis'];
  edibleShare?: Product['edibleShare'];
  gelatinProtein?: boolean;
  verification?: Partial<Record<VerificationField, VerificationRecord[]>>;
}

const appNutrition = (note?: string): VerificationRecord => ({ source: 'app', date: APP, ...(note ? { note } : {}) });
const siteShelf = (note: string): VerificationRecord => ({ source: 'site', date: SITE, note });
const COLD = '+2…+6 °C';

export const CATALOG_INTEGRITY: Record<string, Overlay> = {
  'av-523371': { // Кебаб из мраморной говядины, 140 г: 472 ккал — необычно, но подтверждено источником
    ingredients: { text: 'говядина, сушёные лук и чеснок, концентрат сывороточного белка, молочная сыворотка, декстроза', complete: false },
    shelfLife: { unopenedHours: 72, openedHours: 12, storage: COLD, source: 'site' },
    availability: 'active',
    verification: { nutrition: [appNutrition('472 ккал, Б 18,1, Ж 44,4, У 0 — совпадает с сайтом')], shelfLife: [siteShelf('72 ч, после вскрытия 12 ч')], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-453610': { // Карбонад с соусом из яблок и сельдерея: 454,4 ккал
    ingredients: { text: 'свинина, яблоки, сельдерей, сироп топинамбура, коньяк', complete: false },
    verification: { nutrition: [appNutrition('454,4 ккал, Б 16, Ж 40,8, У 5,8 — совпадает')] },
  },
  'av-1000379': { // Сосиски из индейки: исправлено 130 → 119 ккал
    ingredients: { text: 'индейка, сухое молоко, яичный меланж', complete: false },
    shelfLife: { unopenedHours: 30 * 24, storage: '0…+6 °C', source: 'site' },
    verification: { nutrition: [{ source: 'site', date: '2026-12-08', note: '130 ккал (старое значение)' }, appNutrition('119 ккал, Б 14, Ж 7, У 0 — исправлено')], shelfLife: [siteShelf('30 сут (копия страницы от 2026-10-12)')] },
  },
  'av-312904': { // Сосиски «Сливочные»
    ingredients: { text: 'говядина, свинина, сухие сливки, сахар', complete: false },
    shelfLife: { unopenedHours: 30 * 24, openedHours: 72, storage: '0…+6 °C', source: 'site' },
    availability: 'active',
    verification: { nutrition: [appNutrition('211 ккал, Б 10, Ж 19, У 0 — совпадает')], shelfLife: [siteShelf('30 сут, после вскрытия 72 ч')], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-252265': { // Студень мясной: часть белка — желатин
    ingredients: { text: 'говядина, свиные ножки, говяжьи кости, желатин, морковь, лук, чеснок', complete: false },
    gelatinProtein: true,
    verification: { nutrition: [appNutrition('133,3 ккал, Б 19,2, Ж 5,7, У 1,3 — совпадает')] },
  },
  'av-374216': { // Салат из капусты с огурцом, 500 г (не путать с 120 г: av-396524, av-581858)
    ingredients: { text: 'капуста белокочанная, огурец, укроп, соль, сахар, сок лимона', complete: true },
    availability: 'active',
    verification: { nutrition: [appNutrition('26,9 ккал, Б 1,6, Ж 0,1, У 4,9 — совпадает')], ingredients: [{ source: 'app', date: APP, note: 'масла в видимом полном списке нет' }], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-396524': {
    shelfLife: { unopenedHours: 48, openedHours: 12, storage: COLD, source: 'site' },
    availability: 'active',
    verification: { nutrition: [{ source: 'site', date: SITE, note: '22,1 ккал, Б 1,5, Ж 0,1, У 3,8' }], package: [{ source: 'site', date: SITE, note: '120 г, 229 ₽' }], shelfLife: [siteShelf('48 ч, после вскрытия 12 ч')], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-581858': {
    shelfLife: { unopenedHours: 12, storage: COLD, source: 'site' },
    availability: 'active',
    verification: { nutrition: [{ source: 'site', date: SITE, note: '22,1 ккал, Б 1,5, Ж 0,1, У 3,8 — проверено отдельно' }], package: [{ source: 'site', date: SITE, note: '120 г, 217 ₽' }], shelfLife: [siteShelf('12 ч')], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-546843': { // Лосось горячего копчения, весовой
    ingredients: { text: 'лосось атлантический, соль, сахар, розовый перец', complete: false },
    weightBasis: 'variable',
    verification: { nutrition: [appNutrition('244,2 ккал, Б 26,2, Ж 14,6, У 2 — совпадает')], package: [{ source: 'site', date: '2026-12-08', note: 'весовой, цена за 100 г: 100 г в каталоге — условная упаковка' }] },
  },
  'av-549504': { // Лосось стейк на гриле: 348,4 ккал
    ingredients: { text: 'лосось атлантический, масло подсолнечное, масло оливковое (помас), лимон', complete: false },
    shelfLife: { unopenedHours: 72, openedHours: 12, storage: COLD, source: 'site' },
    verification: { nutrition: [appNutrition('348,4 ккал, Б 23,3, Ж 28, У 0,8 — совпадает')], shelfLife: [siteShelf('72 ч, после вскрытия 12 ч (копия страницы от 2026-10-07)')] },
  },
  'av-218952': { // Солянка мясная
    ingredients: { text: 'бекон, сосиски, сервелат, масло подсолнечное, солёные огурцы, оливки, каперсы; в описании — куриный бульон и свиная грудинка', complete: false },
    verification: { nutrition: [appNutrition('158,4 ккал, Б 7,6, Ж 12,8, У 3,2 — совпадает')] },
  },
  'av-468652': { // Ножка кролика: на кости, на что приходится КБЖУ — неизвестно
    ingredients: { text: 'кролик, томаты, лук, белое вино, сульфиты', complete: false },
    weightBasis: 'bone_in',
    // 1.44.0: КБЖУ на 100 г похожи на мясо без кости (Б 20,9) — считаем по съедобной части. Доля — оценка (кость голени), не с этикетки
    edibleShare: { share: 0.8, source: 'estimate', note: 'кость ножки ≈ 20 % веса; оценка, на упаковке не указано' },
    verification: { nutrition: [appNutrition('244,2 ккал, Б 20,9, Ж 15,4, У 5,5 — совпадает')], edible: [{ source: 'unknown', date: APP, note: 'вес с костью; съедобная часть не указана' }] },
  },
  'av-238049': { // Окунь жареный, 2 шт., 650 г — брутто, рыба целиком
    ingredients: { text: 'окунь, масло подсолнечное рафинированное, мука пшеничная, соль', complete: false },
    weightBasis: 'bone_in',
    // 1.44.0: Б 20,1 на 100 г — это состав мякоти жареной рыбы, а 650 г — две рыбы целиком. Считаем по съедобной части (оценка)
    edibleShare: { share: 0.55, source: 'estimate', note: 'голова, кости, плавники ≈ 45 % веса целой жареной рыбы; оценка, на упаковке не указано' },
    verification: { nutrition: [appNutrition('164,7 ккал, Б 20,1, Ж 8,7, У 1,5 — совпадает')], edible: [{ source: 'unknown', date: APP, note: 'две рыбы целиком; вес без костей неизвестен' }] },
  },
  'av-267294': { // Горбуша натуральная, консервы 245 г: масса с жидкостью
    ingredients: { text: 'рыба, соль', complete: false },
    weightBasis: 'with_liquid',
    shelfLife: { unopenedHours: 24 * 30 * 24, storage: 'не выше +20 °C, в сухом прохладном месте', source: 'site' },
    verification: { nutrition: [appNutrition('138 ккал, Б 21, Ж 6, У 0 — совпадает')], edible: [{ source: 'unknown', date: APP, note: 'масса рыбы без жидкости не указана' }], shelfLife: [siteShelf('24 мес. (копия страницы от 2026-11-05)')] },
  },
  'av-238051': { // Перловка с белыми грибами: 234,2 ккал — подозрительно для готовой крупы, ждёт этикетку
    ingredients: { text: 'крупа перловая, лук, белые грибы, морковь, сельдерей, масло подсолнечное, соль, чеснок, куркума', complete: false },
    shelfLife: { unopenedHours: 5 * 24, storage: COLD, source: 'site' },
    availability: 'active',
    verification: { nutrition: [appNutrition('234,2 ккал, Б 13,2, Ж 2,4, У 40 — совпадает с сайтом, но необычно для готовой крупы: нужна этикетка')], shelfLife: [siteShelf('5 сут; срок после вскрытия не указан')], availability: [{ source: 'site', date: SITE, note: 'карточка с ценой' }] },
  },
  'av-252418': { // Баклажаны жареные с помидорами: 199,3 ккал
    ingredients: { text: 'лук, томаты, перец сладкий, баклажаны, масло подсолнечное, мука пшеничная, кинза, петрушка, чеснок, масло для фритюра, соль, масло оливковое, тимьян, перец чёрный', complete: true },
    verification: { nutrition: [appNutrition('199,3 ккал, Б 2,4, Ж 15,7, У 12,1 — совпадает')] },
  },
  'av-304562': {
    shelfLife: { unopenedHours: 5 * 24, openedHours: 12, storage: COLD, source: 'site' },
    verification: { nutrition: [{ source: 'site', date: SITE, note: '200,8 ккал, Б 16,9, Ж 11,2, У 8,1 — совпадает с каталогом' }], shelfLife: [siteShelf('5 сут, после вскрытия 12 ч')] },
  },
  'av-555719': { // Омлет с индейкой и соусом песто: на карточке 2026-12-10 нет ни состава, ни аллергенов; песто обычно с сыром и кедровыми орехами
    verification: { allergens: [{ source: 'site', date: SITE, note: 'карточка: «Состав продукта» пустой, аллергены не указаны; в каталоге было только «яйцо». При аллергии на молоко и орехи считается неподтверждённым' }] },
  },
  'av-566069': { // Котлеты из мяса птицы паровые 140 г: калорийнее говяжьих на 100 г — за счёт жира, это данные карточки
    verification: { nutrition: [{ source: 'site', date: SITE, note: '233,7 ккал, Б 19,5, Ж 16,5, У 1,8 — совпадает с каталогом; калории сходятся с БЖУ. Вопрос владельца: «не сходится» — разный вес упаковок (140 и 280 г)' }] },
  },
  'av-548014': { // Винегрет: сторонние источники расходятся — официальные значения не меняем
    shelfLife: { unopenedHours: 5 * 24, storage: COLD, source: 'site' },
    verification: { nutrition: [{ source: 'site', date: SITE, note: '31,8 ккал, Б 1,6, Ж 0,2, У 5,9 — совпадает с каталогом' }, { source: 'conflict', date: APP, note: 'сторонний источник даёт другие КБЖУ и состав; не применяем до этикетки' }], shelfLife: [siteShelf('5 сут; «после вскрытия» на странице без значения')] },
  },
  // ---- Наличие: отсутствие в одном месте — не доказательство снятия с продажи ----
  'av-550314': {
    shelfLife: { unopenedHours: 72, openedHours: 12, storage: COLD, source: 'site' },
    availability: 'unknown',
    availabilityNote: 'Не найдена в приложении 2026-12-10; карточка av.ru открывается, но без цены',
    verification: { availability: [{ source: 'app', date: APP, note: 'в приложении не найдена' }, { source: 'site', date: SITE, note: 'карточка есть, цены нет' }], shelfLife: [siteShelf('72 ч, после вскрытия 12 ч')] },
  },
  'av-255327': {
    shelfLife: { unopenedHours: 12, storage: COLD, source: 'site' },
    availability: 'unknown',
    availabilityNote: 'Не найдены в каталоге приложения 2026-12-10; карточка av.ru открывается, но без цены',
    verification: { availability: [{ source: 'app', date: APP, note: 'в приложении нет' }, { source: 'site', date: SITE, note: 'карточка есть, цены нет' }], nutrition: [{ source: 'site', date: SITE, note: '204 ккал, Б 9,4, Ж 13,6, У 11 — совпадает с каталогом' }], shelfLife: [siteShelf('12 ч')] },
  },
  'av-565451': {
    shelfLife: { unopenedHours: 72, openedHours: 12, storage: COLD, source: 'site' },
    availability: 'unknown',
    availabilityNote: 'Карточка av.ru открывается, но без цены (2026-12-10)',
    verification: { availability: [{ source: 'site', date: SITE, note: 'карточка есть, цены нет' }], shelfLife: [siteShelf('72 ч, после вскрытия 12 ч')] },
  },
  'av-455522': {
    shelfLife: { unopenedHours: 72, openedHours: 24, storage: COLD, source: 'site' },
    availability: 'unknown',
    availabilityNote: 'Карточка av.ru открывается, но без цены и без веса упаковки (2026-12-10)',
    weightBasis: 'package_unknown',
    verification: { availability: [{ source: 'site', date: SITE, note: 'карточка есть, цены нет' }], package: [{ source: 'unknown', date: SITE, note: '«100 г» под названием — вес упаковки или единица цены, неясно' }], shelfLife: [siteShelf('72 ч, после вскрытия 24 ч')] },
  },
};

/** Наложить сведения о целостности на товар (id и значения КБЖУ не трогаем). */
export function withIntegrity(p: Product): Product {
  const o = CATALOG_INTEGRITY[p.id];
  if (!o) return p;
  const { ingredients, shelfLife, availabilityNote: _note, ...rest } = o;
  void _note;
  return {
    ...p, ...rest,
    ...(ingredients ? { ingredients: { ...ingredients, source: 'app' as const, date: APP } } : {}),
    ...(shelfLife ? { shelfLife: { ...shelfLife, date: shelfLife.source === 'app' ? APP : SITE } } : {}),
  };
}

/** Можно ли предлагать для покупки (в магазине, корзине, рационе). Снятое с продажи и временно отсутствующее — нет. */
export const purchasable = (p: { availability?: SaleStatus }) => p.availability !== 'discontinued' && p.availability !== 'temporarily_unavailable';
