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
  piece?: { unit: string; grams: number };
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
  /** Часть белка — из желатина (студень): в оценке подбора он считается не полностью */
  gelatinProtein?: boolean;
  /** Проверка по полям: источник и дата (история сохраняется) */
  verification?: Partial<Record<VerificationField, VerificationRecord[]>>;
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
}

export interface Nutrients {
  kcal: number;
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
}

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
  txId?: string;
}

export interface WeightEntry {
  id: string;
  date: string;
  kg: number;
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
}

export interface Personal { hints?: Record<string, string>; said?: Record<string, string>; arina?: { at: string; last?: number; /** Висит до «Спасибо» */ pending?: boolean; thanked?: string }; /** День приложения, когда его последний раз открывали */ seenAt?: string }

export interface DrinkConfig { size: number | null; milk: string | null; addons: string[]; at: string }

export interface VenuePrefs { favorites: string[]; recent: Record<string, string>; visits?: Record<string, number> }

export interface HomeState { dismissed: Record<string, string>; askedOn?: string; notEatenOn?: string }

/** «Нет в магазине / в наличии» на этот визит: не вкус, а наличие. Сбрасывается при новом визите, смене магазина или через 4 часа. */
export interface Availability { scope: string; since: string; ids: string[] }

export interface MealDraft { lines: { itemId: string; v: number }[]; meal: MealType; updatedAt: string }

export interface CartLine { key: string; productId: string; packs: number; grams: number }
