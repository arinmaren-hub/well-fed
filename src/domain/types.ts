// Центральные типы данных Well Fed.
import type { BarcodeMapping } from './barcodes';

export type Reliability = 'verified' | 'approximate' | 'user' | 'demo';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type Role =
  | 'meal' // полноценное блюдо
  | 'main' // мясо/птица/рыба без гарнира
  | 'side' // гарнир
  | 'veg' // овощи и овощные салаты
  | 'salad' // салат с белком
  | 'soup'
  | 'sandwich'
  | 'breakfast'
  | 'dairy'
  | 'snack'
  | 'fruit'
  | 'bread'
  | 'dessert'
  | 'drink'
  | 'treat'; // чипсы и т. п. — не рекомендуем, только для учёта

export interface Per100 {
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  /** null — неизвестно. Никогда не считаем неизвестное нулём. */
  fiber: number | null;
}

export interface Product {
  id: string;
  store: string;
  name: string;
  /** Бренд для магазинных товаров (не кулинарии): по нему проще найти на полке */
  brand?: string | null;
  manufacturer: string | null;
  category: string;
  role: Role;
  meals: MealType[];
  cuisine: string | null;
  serve: 'hot' | 'cold';
  packageWeight: number;
  /** Средний вес одной штуки (для ввода «в штуках»). Ориентировочно. */
  piece?: { unit: string; grams: number; forms?: [string, string, string] };
  per100: Per100;
  price: number | null;
  url: string | null;
  /** Аллергены, заявленные на карточке товара */
  allergens: string[];
  /** true, если полный состав подтверждён (для каталога — false) */
  allergensKnown: boolean;
  heating: 'none' | 'recommended' | 'required';
  heatingInstructions: string | null;
  airfryer: 'confirmed' | 'unknown' | 'no';
  portionable: boolean;
  source: string;
  checkedAt: string;
  reliability: Reliability;
  /** Требует приготовления (сырое мясо и т. п.) — в рекомендации не попадает */
  needsCooking?: boolean;
  /** Блюдо кафе или ресторана (не магазинный товар): берётся порцией целиком, в «Магазине» не показывается */
  venue?: boolean;
  /** Единица объёма упаковки: граммы (по умолчанию) или миллилитры (напитки). КБЖУ тогда — на 100 мл. */
  unit?: 'g' | 'ml';
  /** Свежая выпечка или витрина собственного производства (короткий срок): наличие зависит от магазина и времени дня */
  fresh?: boolean;
  /** Сезонный товар (новогодний, зимний и т. п.): может исчезнуть из продажи */
  seasonal?: boolean;
  /** Вес одной порции, если на карточке указано, из скольких частей состоит упаковка (2 шт. по 75 г) */
  serving?: number;
  // ---- 1.19.5: целостность каталога (src/data/catalogIntegrity.ts). Всё необязательно, схема не меняется ----
  /** Наличие в продаже. Нет поля — как 'active'. Снятое с продажи не предлагается для покупки, но остаётся в дневнике и дома */
  availability?: SaleStatus;
  /** Состав, как он виден в источнике; complete=false — список обрезан или неполный */
  ingredients?: { text: string; complete: boolean; source: VerificationSource; date: string };
  /** Срок годности из источника: от даты изготовления, не от покупки */
  shelfLife?: { unopenedHours?: number; openedHours?: number; storage?: string; source: VerificationSource; date: string };
  /** На что приходится вес упаковки: с костью, с жидкостью, весовой товар, вес упаковки неизвестен */
  weightBasis?: 'bone_in' | 'with_liquid' | 'variable' | 'package_unknown';
  /**
   * 1.44.0: съедобная доля веса (без костей, головы). КБЖУ на 100 г относятся к съедобной части, а вес упаковки —
   * брутто: nutrientsFor считает по съедобной части. source 'estimate' — оценка, не с этикетки.
   */
  edibleShare?: { share: number; source: VerificationSource; note: string };
  /** Часть белка — из желатина (студень): в оценке подбора он считается не полностью */
  gelatinProtein?: boolean;
  // ---- 1.23.0: общий справочник продуктов (store = 'reference'): без цены, упаковки, бренда и наличия ----
  /** Синонимы для поиска (нижний регистр) */
  synonyms?: string[];
  /** Меры из записи справочника; есть только у продуктов общего справочника */
  refUnits?: ReferenceUnit[];
  /** 1.47.0: приготовленная еда без заводской упаковки (общий справочник: варёное, запечённое, жареное, готовое блюдо) */
  homeCooked?: boolean;
  /** Проверка по полям: источник и дата (история сохраняется) */
  verification?: Partial<Record<VerificationField, VerificationRecord[]>>;
  /** 1.30.0: приготовленное дома блюдо (остаток в холодильнике): когда, как хранить, сколько часов, из чего */
  prepared?: { at: string; storage: string; hours: number; from: string[] };
}

export type SaleStatus = 'active' | 'temporarily_unavailable' | 'unknown' | 'discontinued';
/** label — физическая этикетка; app — официальное приложение магазина; site — официальный сайт (app и site, вероятно, одна база); secondary — сторонний источник */
export type VerificationSource = 'label' | 'app' | 'site' | 'secondary' | 'estimate' | 'unknown' | 'conflict';
export type VerificationField = 'nutrition' | 'ingredients' | 'allergens' | 'package' | 'edible' | 'shelfLife' | 'availability';
export interface VerificationRecord { source: VerificationSource; date: string; note?: string }

export interface StoreCatalog {
  schemaVersion: number;
  catalogVersion: string;
  store: { id: string; name: string; site: string | null; kind?: 'shop' | 'venue' };
  products: Product[];
}

export type Sex = 'male' | 'female';
export type Activity = 'low' | 'moderate' | 'high' | 'very_high';
export type GoalMode = 'lose' | 'maintain';

export interface Profile {
  name: string;
  sex: Sex;
  age: number;
  heightCm: number;
  startWeight: number;
  currentWeight: number;
  goalWeight: number;
  activity: Activity;
  mode: GoalMode;
  calorieTarget: number;
  proteinMin: number;
  proteinMax: number;
  fatTarget: number;
  fiberTarget: number;
  mealsPerDay: number; // 2–5, без учёта перекусов
  snacks: boolean;
  allergies: string[];
  dislikes: string[]; // свободный текст: «творог», «грибы»
  diet: string[]; // «без свинины», «вегетарианское» и т. п.
  equipment: Equipment;
  milestones: number[];
  whoopAvgKcal: number | null;
  /** 1.45: версия формулы, по которой рассчитаны цели. Нет поля — цели настроены раньше и автоматически не меняются. */
  targetsFormula?: 1 | 2;
  /** 1.45: человек отметил, что ему нужно особое питание по медицинским причинам. Какое именно — не спрашиваем и не храним. */
  specialNutrition?: boolean;
}

export interface Equipment {
  fridge: boolean;
  airfryer: boolean;
  microwave: boolean;
  stove: boolean;
  oven: boolean;
  freezer: boolean;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Settings {
  theme: ThemeMode;
  onboarded: boolean;
  /** Час начала суток приложения (по умолчанию 5:00): еда до этого часа — во вчерашний день */
  dayStartHour?: number;
  /** Когда последний раз сохраняли резервную копию (YYYY-MM-DD) */
  lastBackupAt?: string;
  /** Когда нажали «Позже» на напоминании о копии */
  backupSnoozedAt?: string;
  /** Когда начали пользоваться приложением */
  startedAt?: string;
  /** Когда и при каком весе последний раз настраивали или пересматривали цели питания */
  targetsReview?: { date: string; weight: number };
  /** 1.33.0: запоминать ли само из «Что съедено?» (слова, порции, вкусы, предложение названия). Нет поля — да */
  memoryLearning?: boolean;
  /**
   * 1.46.0: в каких магазинах каталога покупаю ('azbuka'). Нет поля — как раньше: предлагаю покупки в «Азбуке вкуса».
   * Пустой список — покупаю в других магазинах: подсказки из того, что дома, и из заведений, без покупок в «Азбуке».
   */
  shopStores?: string[];
}

export interface Nutrients {
  kcal: number;
  /** 1.24.0: калорийность неизвестна (ненайденный продукт из быстрого ввода): здесь 0, в итогах — «не менее» */
  kcalUnknown?: boolean;
  /** Если белок продукта неизвестен, здесь 0 и proteinUnknown = true (в суммах показываем «не менее»). */
  protein: number;
  proteinUnknown?: boolean;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
}

/** Запись о съеденном. Пищевая ценность сохраняется снимком, чтобы обновление каталога не меняло историю. */
export interface DiaryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  meal: MealType;
  productId: string | null;
  name: string;
  grams: number | null;
  /** Единица для grams: 'ml' у напитков; по умолчанию граммы */
  unit?: 'g' | 'ml';
  nutrients: Nutrients;
  approximate: boolean;
  source: 'catalog' | 'user' | 'restaurant' | 'estimate' | 'fridge' | 'skip';
  /** Действие, которым создана запись (для точной отмены) */
  txId?: string;
  /**
   * 1.44.0: откуда взялся выбор (отдельно от source — откуда цифры и запас). Нет поля — происхождение неизвестно
   * (записи до 1.44.0): его не придумываем. Привычку подтверждают только собственные выборы.
   */
  origin?: EntryOrigin;
}

/**
 * Происхождение записи дневника:
 * independent — человек выбрал и записал сам; recommended — принял предложенное приложением (вариант, план, подборка);
 * usual — записано кнопкой «Как обычно» (повтор, не новое наблюдение); saved — своё сохранённое блюдо.
 */
export type EntryOrigin = 'independent' | 'recommended' | 'usual' | 'saved';

export interface FridgeItem {
  id: string;
  productId: string;
  name: string;
  packageWeight: number;
  remainingGrams: number;
  purchasedAt: string;
  expiresAt: string | null;
  /** Срок поставлен приложением примерно, а не введён с упаковки */
  expiresApprox?: boolean;
  opened: boolean;
  /** 1.19.5: когда эту упаковку открыли (первое частичное списание) */
  openedAt?: string;
  /** Срок до вскрытия, если после вскрытия он сократился: эффективный срок не позже исходного */
  expiresOriginal?: string | null;
  /** Когда остаток последний раз подтвердили («Что ещё осталось дома?», «Изменить количество») */
  checkedAt?: string;
  /** 1.44.0: когда человек сам указал или подтвердил срок («Сохранить срок»): для открытого скоропортящегося — подтверждение после вскрытия */
  expiryCheckedAt?: string;
  txId?: string;
  /** 1.31.0: не настоящая партия, а отметка «Всегда дома: Есть» — для подбора «есть дома»; в холодильнике не показывается */
  pantry?: true;
}

export interface WeightEntry {
  id: string;
  date: string;
  kg: number;
}

/** 1.39.0: замер талии, см (раздел «Прогресс») */
export interface WaistEntry {
  id: string;
  date: string;
  cm: number;
}

export interface WhoopEntry {
  id: string;
  date: string;
  kcal: number;
}

export interface Preferences {
  /** Накопленный рейтинг продукта: + выбор/съедено, − отказ */
  scores: Record<string, number>;
  /** Когда оценка продукта менялась последний раз (дата): старые оценки постепенно ослабевают — вкусы меняются */
  scoreAt?: Record<string, string>;
  favorites: string[];
  disliked: string[]; // id продуктов, исключённых полностью
  hotPreference: number; // −1…+1
  /** Что недавно показывали в подборе: id → {дата, сколько раз}. Нужно для разнообразия. */
  shown?: Record<string, { d: string; n: number }>;
  /** «Сегодня не хочется»: id → дата. Действует только в этот день, не влияет на обучение. */
  notToday?: Record<string, string>;
}

export interface ComboItem {
  productId: string;
  grams: number;
  /** 1.21.7: из каких партий холодильника списывать (в этом порядке). Партии могут быть разными вариантами одного свежего продукта. */
  lots?: string[];
}

export interface PlannedMeal {
  meal: MealType;
  items: ComboItem[];
  locked?: boolean;
  /** «Сегодня поем вне дома»: продукты не покупаем и из запасов не списываем */
  away?: boolean;
}

export interface PlanDay {
  date: string;
  meals: PlannedMeal[];
}

export interface SavedDay {
  id: string;
  title: string;
  meals: PlannedMeal[];
}

export interface Plan {
  createdAt: string;
  days: PlanDay[];
}

export interface PurchaseRecord {
  id: string;
  date: string;
  productId: string;
  packs: number;
}

export interface RecommendationLog {
  id: string;
  date: string;
  context: string;
  productIds: string[];
  action: 'chosen' | 'rejected' | 'shown';
}

export interface AppData {
  schemaVersion: number;
  settings: Settings;
  profile: Profile | null;
  diary: DiaryEntry[];
  fridge: FridgeItem[];
  weights: WeightEntry[];
  /** 1.39.0: замеры талии. Необязательное поле без смены схемы: в старых данных его нет */
  waist?: WaistEntry[];
  whoop: WhoopEntry[];
  prefs: Preferences;
  userProducts: Product[];
  plan: Plan | null;
  savedDays: SavedDay[];
  shoppingChecked: string[];
  /** Дополнительные позиции списка покупок (из рекомендаций) */
  shoppingExtra: ComboItem[];
  /** Продукты, которые человек сам убрал из списка покупок: не возвращаются сами после пересборки рациона */
  shoppingRemoved?: string[];
  purchases: PurchaseRecord[];
  recLog: RecommendationLog[];
  /** Корзина в магазине — сохраняется, пока не нажали «Куплено» или «Съедено сейчас» */
  cart?: CartLine[];
  /** Черновики «Собрать трапезу» в заведениях: по id заведения. Не влияют на КБЖУ, пока не нажали «Уже съел». */
  mealDrafts?: Record<string, MealDraft>;
  /** Временно недоступные продукты на текущий визит */
  availability?: Availability;
  /** 1.21.1: сколько разных визитов подряд продукта не было (id → число, дата, визит). Не вкус: сбрасывается покупкой */
  missingHistory?: Record<string, { n: number; last: string; visit: string }>;
  /** 1.21.2: когда спрашивали «Остальное дома?» по продукту (productId → дата), чтобы не спрашивать снова */
  leftoverAsked?: Record<string, string>;
  /** Главный экран: «Скрыть» (время по ключу карточки) и ответы на «Сегодня уже была еда?» */
  home?: HomeState;
  /** Заведения: избранные и когда открывали последний раз (id → ISO-время) */
  venuePrefs?: VenuePrefs;
  /** Последняя настройка напитка в заведении: «venueId:itemId» → объём, молоко, добавки */
  drinkConfigs?: Record<string, DrinkConfig>;
  /** Недавние отправки (ключ действия → ISO-время): повторное нажатие или повторная доставка не записывают дважды */
  recentTx?: Record<string, string>;
  /** Подсказки, тёплые фразы и пасхалка: что и когда уже показано. Только на устройстве. */
  personal?: Personal;
  /** Штрихкоды, подтверждённые на этом устройстве или загруженные из CSV (src/domain/barcodes.ts). Только на устройстве и в резервной копии. */
  barcodes?: BarcodeMapping[];
  // ---- 1.25.1: личная память быстрого ввода (только на устройстве и в резервной копии) ----
  /** Подтверждённые соответствия «как называю» → продукт: «хлеб» → id твоего хлеба */
  quickMap?: Record<string, string>;
  /** 1.28.0: недописанный быстрый ввод — переживает закрытие окна и приложения (до записи или «Очистить», не дольше 12 ч) */
  quickDraft?: QuickDraft;
  /** 1.29.0: твои блюда — сохранённые сочетания с личным названием («Мой бутерброд») */
  dishes?: SavedDish[];
  /** Сочетания, для которых на «Дать название?» ответили «Не надо» (подпись = продукты через «+») */
  dishPromptOff?: string[];
  /** 1.32.0: вкус в контексте — какие добавки человек сам выбрал к какой сборке («Салат с курицей|заправка: горчица и масло») */
  tastePairs?: Record<string, { n: number; at: string }>;
  /** 1.36.0: «Забыть» привычку в «Памяти»: ключ (p:продукт или c:сочетание) → дата. Записи дневника до этой даты для привычки не считаются */
  habitsOff?: Record<string, string>;
  /** Подтверждённая порция продукта: мера и сколько («2 толстых ломтика»). Порция — не вкус: в подбор не идёт */
  portionPrefs?: Record<string, { optId: string; count: number }>;
  /** Сколько ломтиков или штук в упаковке, если человек один раз подсказал (id → число) */
  packCounts?: Record<string, number>;
  /** 1.27.0: «Всегда дома» — что должно быть дома всегда. Это отметки, не запасы: холодильник (fridge) не трогают */
  pantry?: PantryItem[];
  /** 1.27.2: какая версия приложения последней записала эти данные. Если данные открывает более старая версия
   * (старый кэш установленного приложения), она сначала сохраняет их нетронутую копию — новые поля не пропадут. */
  writtenBy?: string;
}

export interface Personal { hints?: Record<string, string>; said?: Record<string, string>; arina?: { at: string; last?: number; /** Висит до «Спасибо» */ pending?: boolean; thanked?: string; /** Последний отработанный день из ARINA_DAYS */ forced?: string }; /** День приложения, когда его последний раз открывали */ seenAt?: string }

export interface DrinkConfig { size: number | null; milk: string | null; addons: string[]; at: string }

export interface VenuePrefs { favorites: string[]; recent: Record<string, string>; visits?: Record<string, number> }

export interface HomeState { dismissed: Record<string, string>; askedOn?: string; notEatenOn?: string }

/** «Нет в магазине / в наличии» на этот визит: не вкус, а наличие. Сбрасывается при новом визите, смене магазина или через 4 часа. */
export interface Availability { scope: string; since: string; ids: string[] }

export interface MealDraft { lines: { itemId: string; v: number }[]; meal: MealType; updatedAt: string }

/** 'unknown' — только что добавлено, человек ещё не отметил, есть ли дома (не считаем, что есть) */
export interface QuickDraftItem { raw: string; query?: string; productId: string | null; optId: string; count: number; missing?: string; approx?: boolean; chooseIds?: string[]; dish?: string }
/** Ингредиент своего блюда: точный продукт, мера и сколько (граммы — на случай, если меры у продукта больше нет). */
export interface SavedDishItem { productId: string; optId: string; count: number; grams: number }
export interface SavedDish { id: string; name: string; items: SavedDishItem[]; createdAt: string; updatedAt: string }
export interface QuickDraft { text: string; meal: MealType; items?: QuickDraftItem[]; at: string }

export type PantryStatus = 'unknown' | 'have' | 'low' | 'out';
export interface PantryItem { productId: string; status: PantryStatus; addedAt: string }

export interface CartLine { key: string; productId: string; packs: number; grams: number }

// ---------- 1.21.9: общий справочник продуктов (не ассортимент магазина) ----------
// Данные: src/data/reference/foods.json, описание полей и правил: src/data/reference/README.md.

/** Группа справочного продукта: для поиска, отделов и подходящих мер. */
export type ReferenceGroup =
  | 'vegetable' | 'mushroom' | 'legume' | 'fruit' | 'berry' | 'herb' | 'greens' | 'nut' | 'seed'
  | 'oil' | 'butter' | 'spread' | 'sauce' | 'condiment' | 'spice' | 'bread' | 'bakery' | 'grain' | 'cereal' | 'pasta'
  | 'dairy' | 'cheese' | 'egg' | 'meat' | 'poultry' | 'offal' | 'sausage' | 'fish' | 'seafood'
  | 'sweet' | 'sweetener' | 'drink' | 'prepared';

/** Состояние: сырое/варёное, сухое/готовое, свежее/сушёное и т. п. — разные записи, не одна. */
export type ReferenceState = 'raw' | 'cooked' | 'boiled' | 'fried' | 'baked' | 'grilled' | 'steamed' | 'dry' | 'prepared' | 'fresh' | 'dried' | 'canned' | 'frozen' | 'smoked' | 'pickled' | 'roasted' | 'ready';

/** Источник цифр. Ничего не выдумываем: без источника записи нет. */
export interface ReferenceSource {
  /** 'USDA FDC SR Legacy' | 'USDA FDC Foundation' | 'USDA FDC FNDDS' | 'UK CoFID' | другое с названием */
  dataset: string;
  /** Версия выпуска набора, например '2018-04' (SR Legacy) или '2021' (CoFID) */
  version: string;
  /** Идентификатор записи в источнике (FDC ID, код CoFID) */
  recordId: string;
  /** Название записи в источнике, как есть */
  name: string;
}

/** Бытовая мера справочного продукта: «штука», «ломтик обычный», «ч. л.», «горсть». */
export interface ReferenceUnit {
  /** Код меры: piece, slice, slice_thin, slice_thick, tsp, tsp_heaped, tbsp, tbsp_heaped, handful, half_handful, sprig, pinch, bunch, cup, glass, layer_thin, layer, layer_generous, cube, grated, portion */
  id: string;
  /** Формы слова для 1, 2, 5: ['хурма', 'хурмы', 'хурм'] */
  forms: [string, string, string];
  /** Граммы съедобной части (или мл для напитков) на одну меру */
  grams: number;
  /** Откуда вес меры: 'USDA FDC portion 1 fruit (2-1/2" dia)', 'оценка: средний ломтик 30 г' */
  source: string;
  /** Меру по умолчанию показываем первой */
  default?: boolean;
}

export interface ReferenceFood {
  /** Стабильный ID: 'ref-' + латиница/цифры/дефисы, не меняется между выпусками */
  id: string;
  /** Русское название для показа: «Хурма» */
  name: string;
  /** Синонимы и разговорные названия в нижнем регистре: ['королёк', 'шарон'] */
  synonyms: string[];
  group: ReferenceGroup;
  state: ReferenceState;
  /** Важный вариант: «2,5%», «несладкий», «без кожи», «очищенный». Разные варианты — разные записи */
  variant?: string;
  /** На 100 г съедобной части (или 100 мл, если unit = 'ml'). null — неизвестно (не ноль!) */
  per100: { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; fiber: number | null };
  unit?: 'ml';
  /** Доля съедобной части от веса покупки (кожура, косточки), 0..1 — если она есть */
  edibleShare?: number;
  /** Откуда доля съедобной части: 'UK CoFID 2021, 14-259 «Sharon fruit, flesh only»' */
  edibleShareSource?: string;
  /** Бытовые меры, подходящие этому продукту (не все подряд) */
  units: ReferenceUnit[];
  source: ReferenceSource;
  /** Насколько цифры могут отличаться от конкретного продукта: 'low' — стандартный продукт, 'high' — сильно зависит от рецепта/сорта */
  uncertainty: 'low' | 'medium' | 'high';
  allergens?: string[];
  /** Только если состав аллергенов действительно известен для этого вида продукта */
  allergensKnown?: boolean;
  note?: string;
}

export interface ReferenceDataset {
  schemaVersion: 1;
  /** Версия выпуска справочника, например '2026-12-10.1' */
  datasetVersion: string;
  /** Атрибуция и лицензии источников */
  attribution: { dataset: string; license: string; citation: string; url: string }[];
  foods: ReferenceFood[];
}
