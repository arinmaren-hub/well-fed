// Общий справочник продуктов (1.23.0): хурма, укроп, пармезан, горчица… — то, чего может не быть в каталоге магазина.
// Это НЕ ассортимент «Азбуки вкуса»: без артикула, цены, упаковки, бренда и наличия. В «Магазине» показывается
// только как запасной вариант поиска («Из общего справочника»), в подбор и рекомендации покупок не попадает.
// Купленное становится обычным запасом дома (холодильник), съеденное — записью дневника со снимком КБЖУ.
// Данные: src/data/reference/foods.json (правила — README.md рядом). Компактный файл, в основном бандле: записи
// дневника, холодильника и корзины ссылаются на ID справочника и должны находиться сразу, в том числе офлайн.
import data from './reference/foods.json';
import type { MealType, Product, ReferenceDataset, ReferenceFood, ReferenceGroup, Role } from '../domain/types';

export const REFERENCE_STORE = 'reference';

const CATEGORY: Record<ReferenceGroup, string> = {
  vegetable: 'Овощи', mushroom: 'Овощи', legume: 'Овощи', fruit: 'Фрукты и ягоды', berry: 'Фрукты и ягоды',
  herb: 'Зелень', greens: 'Зелень', nut: 'Орехи', seed: 'Орехи',
  oil: 'Масло, мёд, соусы', butter: 'Масло, мёд, соусы', spread: 'Масло, мёд, соусы', sauce: 'Масло, мёд, соусы',
  condiment: 'Масло, мёд, соусы', spice: 'Масло, мёд, соусы', sweetener: 'Масло, мёд, соусы',
  bread: 'Хлеб', bakery: 'Хлеб', grain: 'Крупы и макароны', cereal: 'Крупы и макароны', pasta: 'Крупы и макароны',
  dairy: 'Молочные продукты', cheese: 'Сыры', egg: 'Молочные продукты',
  meat: 'Мясо', poultry: 'Птица', offal: 'Мясо', sausage: 'Мясо', fish: 'Рыба', seafood: 'Морепродукты',
  sweet: 'Десерты', drink: 'Напитки', prepared: 'Горячие блюда',
};

const ROLE: Record<ReferenceGroup, Role> = {
  vegetable: 'veg', mushroom: 'veg', legume: 'veg', fruit: 'fruit', berry: 'fruit', herb: 'veg', greens: 'veg',
  nut: 'snack', seed: 'snack', oil: 'side', butter: 'side', spread: 'side', sauce: 'side', condiment: 'side', spice: 'side', sweetener: 'side',
  bread: 'bread', bakery: 'bread', grain: 'side', cereal: 'side', pasta: 'side', dairy: 'dairy', cheese: 'dairy', egg: 'main',
  meat: 'main', poultry: 'main', offal: 'main', sausage: 'main', fish: 'main', seafood: 'main', sweet: 'dessert', drink: 'drink', prepared: 'meal',
};

const ALL_MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
/**
 * Этап 3: к какому приёму пищи продукт справочника обычно подходит — как у товаров каталога (там это поле карточки).
 * Не запрет: человек может записать что угодно когда угодно; это только для подсказок (голубцы не на завтрак, творог не на ужин первым).
 */
function mealsOf(f: ReferenceFood, role: Role): MealType[] {
  if (role === 'breakfast') return ['breakfast', 'snack'];
  if (f.group === 'prepared') return role === 'snack' ? ['snack'] : role === 'sandwich' ? ALL_MEALS : role === 'salad' ? ['lunch', 'dinner', 'snack'] : ['lunch', 'dinner'];
  switch (f.group) {
    case 'meat': case 'poultry': case 'offal': case 'fish': case 'seafood': case 'grain': case 'pasta': case 'legume':
      return ['lunch', 'dinner'];
    case 'sausage': return ['breakfast', 'lunch', 'dinner'];
    case 'cereal': return f.state === 'dry' ? ALL_MEALS : ['breakfast', 'lunch', 'dinner'];
    case 'dairy': case 'cheese': case 'fruit': case 'berry': case 'nut': case 'seed': return ['breakfast', 'snack'];
    case 'sweet': return ['snack'];
    case 'vegetable': case 'mushroom': case 'greens':
      return f.state === 'raw' || f.state === 'fresh' ? ALL_MEALS : ['lunch', 'dinner'];
    default: return ALL_MEALS;
  }
}
/** Свежее, что считают штуками (хурма, авокадо, помидор): учёт как у фруктов и овощей россыпью. */
const PIECE_GROUPS = new Set<ReferenceGroup>(['fruit', 'berry', 'vegetable', 'mushroom']);
const NEEDS_COOKING = new Set(['raw']);
/** 1.47.0: приготовленное (дома или как в столовой) — без заводской упаковки и срока «после вскрытия» */
const COOKED_STATES = new Set(['boiled', 'baked', 'fried', 'prepared', 'roasted', 'steamed', 'stewed', 'grilled']);
const RAW_ANIMAL = new Set<ReferenceGroup>(['meat', 'poultry', 'offal', 'fish', 'seafood', 'egg']);

/** 1.46.0: каша (сваренная крупа или хлопья) — завтрак, а не гарнир */
const PORRIDGE = /каш/i;
/**
 * 1.46.0: группа «готовое» в справочнике широкая. Роль — по смыслу блюда, как у товаров каталога:
 * суп, салат, гарнир, перекус, сэндвич; блюдо без гарнира внутри (тефтели в соусе, бефстроганов) — основное к гарниру;
 * блюдо с гарниром внутри (голубцы с рисом, лазанья, плов) — блюдо целиком.
 */
function preparedRole(f: ReferenceFood): Role {
  const n = `${f.name} ${f.variant ?? ''}`;
  if (/суп|борщ|(^|\s)щи|минестроне|солянк|(^|\s)уха/i.test(n)) return 'soup';
  if (/салат/i.test(f.name)) return 'salad';
  if (/чипс|попкорн|начос/i.test(n)) return 'snack';
  if (/бургер|шаурм|гирос|сэндвич|бутерброд/i.test(n)) return 'sandwich';
  if (/^(картофельное пюре|картофель фри|клёцки|галушки)/i.test(f.name)) return 'side';
  if (/без гарнира|тефтел|котлет|наггетс|фалафел/i.test(n) && !/рис|греч|картоф|макарон|паст[аы]|лапш/i.test(n)) return 'main';
  return 'meal';
}
function roleOf(f: ReferenceFood): Role {
  if ((f.group === 'cereal' || f.group === 'grain') && PORRIDGE.test(f.name) && f.state !== 'dry') return 'breakfast';
  if (f.group === 'prepared') return preparedRole(f);
  return ROLE[f.group];
}

/**
 * 1.46.0: можно ли предлагать этот продукт справочника в обычном подборе, когда он есть дома.
 * Только готовое к еде: без сырого мяса, рыбы, яиц и круп, без сухих круп и макарон, без заморозки;
 * масла, соусы, специи, подсластители и зелень — добавки к блюду, а не еда сами по себе.
 */
const NOT_A_DISH = new Set<ReferenceGroup>(['oil', 'butter', 'spread', 'sauce', 'condiment', 'spice', 'sweetener', 'herb']);
export function homeReady(f: ReferenceFood): boolean {
  if (NOT_A_DISH.has(f.group)) return false;
  if (f.state === 'frozen') return false;
  if (f.state === 'raw' && !['vegetable', 'fruit', 'berry', 'greens', 'nut', 'seed'].includes(f.group)) return false;
  if (f.state === 'dry' && !['bread', 'nut', 'seed'].includes(f.group)) return false;
  return true;
}

/** Запись справочника → продукт приложения. Ничего магазинного не добавляем: цена null, упаковки нет. */
export function referenceProduct(f: ReferenceFood, datasetVersion = ''): Product {
  const def = f.units.find((x) => x.default) ?? f.units[0];
  const piece = f.units.find((x) => x.id === 'piece');
  const fresh = PIECE_GROUPS.has(f.group) && !!piece && (f.state === 'raw' || f.state === 'fresh');
  return {
    id: f.id,
    store: REFERENCE_STORE,
    name: f.variant ? `${f.name}, ${f.variant}` : f.name,
    brand: null,
    manufacturer: null,
    category: CATEGORY[f.group],
    role: roleOf(f),
    meals: mealsOf(f, roleOf(f)),
    cuisine: null,
    serve: f.state === 'raw' || f.state === 'fresh' || f.group === 'drink' ? 'cold' : 'hot',
    // Не упаковка: вес одной обычной меры (одна хурма, одна ложка) — шаг покупки и записи
    packageWeight: def?.grams ?? 100,
    ...(fresh ? { piece: { unit: piece.forms[0], grams: piece.grams, forms: piece.forms } } : {}),
    per100: { ...f.per100 },
    price: null,
    url: null,
    allergens: f.allergens ?? [],
    allergensKnown: f.allergensKnown === true,
    heating: 'none',
    heatingInstructions: null,
    airfryer: 'unknown',
    portionable: true,
    source: `Общий справочник: ${f.source.dataset} ${f.source.version}, запись ${f.source.recordId} («${f.source.name}»)${datasetVersion ? `, выпуск ${datasetVersion}` : ''}`,
    checkedAt: datasetVersion,
    reliability: 'approximate',
    ...(NEEDS_COOKING.has(f.state) && RAW_ANIMAL.has(f.group) ? { needsCooking: true } : {}),
    ...(f.unit === 'ml' ? { unit: 'ml' as const } : {}),
    weightBasis: 'variable',
    synonyms: f.synonyms,
    ...(fresh ? {} : { refUnits: f.units }),
    ...(COOKED_STATES.has(f.state) ? { homeCooked: true } : {}),
  };
}

let foods: ReferenceFood[] = (data as unknown as ReferenceDataset).foods;
let version = (data as unknown as ReferenceDataset).datasetVersion;
let cache: Product[] | null = null;

/** Все продукты общего справочника (в «Магазине» — только через поиск, в подбор не попадают). */
export function referenceProducts(): Product[] {
  if (!cache) cache = foods.map((f) => referenceProduct(f, version));
  return cache;
}

export const isReferenceProduct = (p: { store: string }) => p.store === REFERENCE_STORE;

let readyCache: Set<string> | null = null;
/** 1.46.0: id продуктов справочника, готовых к еде (homeReady) */
export function homeReadyReferenceIds(): Set<string> {
  if (!readyCache) readyCache = new Set(foods.filter(homeReady).map((f) => f.id));
  return readyCache;
}

/**
 * 1.46.0: продукты справочника, которые сейчас есть дома и готовы к еде, — для обычного подбора.
 * Купить их приложение не предлагает (нет ни цены, ни упаковки, ни магазина): только то, что уже дома.
 */
export function homeReferenceProducts(stock: { productId: string; remainingGrams: number }[]): Product[] {
  const ids = new Set(stock.filter((f) => f.remainingGrams > 0).map((f) => f.productId));
  const ready = homeReadyReferenceIds();
  return referenceProducts().filter((p) => ids.has(p.id) && ready.has(p.id));
}

/** Для тестов: подменить выпуск справочника. */
export function setReferenceFoods(next: ReferenceFood[], v = 'test') {
  foods = next;
  version = v;
  cache = null;
  readyCache = null;
}
