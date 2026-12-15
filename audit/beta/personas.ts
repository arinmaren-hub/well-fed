// Pre-Beta Intelligence Audit (2026-12-14): восемь синтетических персон. Все данные вымышленные.
// «Скрытый вкус» (likes/dislikes) знает только персона: приложение его не видит и учится только по действиям.
import type { Equipment, MealType, Profile } from '../../src/domain/types';
import { suggestTargetsV1 } from '../../src/domain/targets';

export type Meal = [string, number][]; // [productId, grams]
export interface BetaPersona {
  id: string;
  title: string;
  profile: Profile;
  /** Бюджет на еду, ₽ в день (для решения «покупать или нет» и для отчёта) */
  budget: number;
  /** Аппетит: доля «очень голоден» в день */
  hungryRate: number;
  /** Расписание: приём, час, минуты, вероятность, что приём вообще будет */
  schedule: { meal: MealType; h: number; m: number; p: number }[];
  likes: RegExp;
  dislikes: RegExp;
  /** Покупает ли в «Азбуке вкуса» вообще */
  shopsAzbuka: boolean;
  /** Готов ли собрать простую еду дома из продуктов (идеи «Собрать») */
  assembles: boolean;
  /** Насколько охотно соглашается на первую подходящую подсказку без любимого продукта (0…1) */
  openness: number;
  /** Свои привычные блюда (независимо от приложения) */
  own: Partial<Record<MealType, Meal[]>>;
  /** Заведения: день недели (0 = вс) → заведение и приём */
  venues: { dow: number[]; venue: string; meal: MealType }[];
  /** Что лежит дома в начале (для новой и для опытной версии одинаково): id, граммы, срок в днях от старта (null — не указан) */
  startStock: [string, number, number | null][];
  /** Своя закупка продуктов (не по подсказке): каждые N дней, что именно и на сколько дней срок */
  restock?: { every: number; items: [string, number, number | null][] };
}

const EQ = (o: Partial<Equipment> = {}): Equipment => ({ fridge: true, airfryer: false, microwave: true, stove: false, oven: false, freezer: false, ...o });

function prof(o: Partial<Profile> & Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity' | 'mode'>): Profile {
  // Персоны — уже настроенные пользователи: цели по формуле до 1.45 (её не меняют сами), чтобы прогоны были сравнимы с аудитом 1.42.0
  const t = suggestTargetsV1(o);
  return {
    name: '', startWeight: o.currentWeight, calorieTarget: t.calorieTarget, proteinMin: t.proteinMin, proteinMax: t.proteinMax,
    fatTarget: t.fatTarget, fiberTarget: t.fiberTarget, mealsPerDay: 3, snacks: true, allergies: [], dislikes: [], diet: [], milestones: [],
    whoopAvgKcal: null, equipment: EQ(), ...o,
  };
}

export const PERSONAS: BetaPersona[] = [
  {
    id: 'B1-ready-lose', title: 'Мужчина, лишний вес, плавное снижение, в основном готовая еда',
    profile: prof({ sex: 'male', age: 41, heightCm: 182, currentWeight: 114, goalWeight: 92, activity: 'low', mode: 'lose', equipment: EQ({ airfryer: true }) }),
    budget: 1500, hungryRate: 0.2, openness: 0.55, shopsAzbuka: true, assembles: false,
    schedule: [{ meal: 'breakfast', h: 11, m: 0, p: 0.55 }, { meal: 'lunch', h: 15, m: 0, p: 0.85 }, { meal: 'snack', h: 18, m: 0, p: 0.3 }, { meal: 'dinner', h: 21, m: 30, p: 0.95 }],
    likes: /котлет|куриц|плов|бефстроган|паст|борщ|суп|гуляш|пельмен|сырник|омлет|говяд|язык|картоф/i,
    dislikes: /тофу|киноа|хумус|чиа|смузи|авокадо|спарж|рукол|кус-кус|кускус|булгур|полб/i,
    own: {
      breakfast: [[['av-592459', 240]], [['av-582126', 150]], [['av-255380', 160]]],
      lunch: [[['av-497908', 270]], [['av-410039', 270], ['av-304562', 140]], [['av-371081', 220]], [['av-249780', 290]]],
      dinner: [[['av-238004', 350]], [['av-511999', 315]], [['av-465337', 250]], [['av-497908', 270]]],
      snack: [[['gen-mandarin', 150]], [['av-230418', 150]]],
    },
    venues: [{ dow: [2], venue: 'vkusnoitochka', meal: 'lunch' }],
    startStock: [],
  },
  {
    id: 'B2-female-maintain', title: 'Женщина, нормальный вес, поддержание',
    profile: prof({ sex: 'female', age: 33, heightCm: 166, currentWeight: 60, goalWeight: 60, activity: 'moderate', mode: 'maintain' }),
    budget: 1000, hungryRate: 0.03, openness: 0.6, shopsAzbuka: true, assembles: true,
    schedule: [{ meal: 'breakfast', h: 8, m: 30, p: 0.9 }, { meal: 'lunch', h: 13, m: 0, p: 0.9 }, { meal: 'snack', h: 16, m: 30, p: 0.6 }, { meal: 'dinner', h: 19, m: 30, p: 0.9 }],
    likes: /салат|рыб|лосос|треск|творог|йогурт|овощ|гречк|суп|индейк|ягод|голубик|киви/i,
    dislikes: /пельмен|сосиск|колбас|бургер|майонез|наггетс|жарен/i,
    own: {
      breakfast: [[['av-391949', 190], ['gen-apple', 180]], [['av-276615', 300]]],
      lunch: [[['av-334460', 250]], [['av-247369', 300], ['av-353828', 180]]],
      dinner: [[['av-466842', 200]], [['av-382694', 210]]],
      snack: [[['gen-apple', 180]], [['gen-carrot', 100]]],
    },
    venues: [],
    startStock: [['av-391949', 190, 6], ['gen-apple', 360, 5]],
  },
  {
    id: 'B3-active-maintain', title: 'Физически активный взрослый, поддержание',
    profile: prof({ sex: 'male', age: 28, heightCm: 180, currentWeight: 78, goalWeight: 78, activity: 'very_high', mode: 'maintain' }),
    budget: 2500, hungryRate: 0.25, openness: 0.7, shopsAzbuka: true, assembles: false,
    schedule: [{ meal: 'breakfast', h: 7, m: 30, p: 0.95 }, { meal: 'lunch', h: 12, m: 30, p: 0.95 }, { meal: 'snack', h: 16, m: 0, p: 0.85 }, { meal: 'dinner', h: 20, m: 0, p: 0.95 }],
    likes: /куриц|говяд|рис|гречк|омлет|творог|паст|лосос|индейк|стейк|котлет|кебаб|банан/i,
    dislikes: /печень|холодец|студен|заливн/i,
    own: {
      breakfast: [[['av-582126', 300]], [['av-592459', 240], ['av-391949', 190]]],
      lunch: [[['av-469267', 360]], [['av-335018', 210], ['av-463068', 180]]],
      dinner: [[['av-549504', 200], ['av-469452', 150]], [['av-412647', 280], ['av-414192', 220]]],
      snack: [[['av-317853', 340]], [['av-230418', 150], ['av-391949', 190]]],
    },
    venues: [{ dow: [6], venue: 'karavaevy', meal: 'lunch' }],
    startStock: [['av-317853', 340, 4], ['av-230418', 150, 4], ['av-469452', 150, 2], ['av-412647', 140, 3], ['av-582126', 150, 3]],
  },
  {
    id: 'B4-low-activity', title: 'Взрослый с низкой активностью (67 лет), поддержание, небольшой аппетит',
    profile: prof({ sex: 'female', age: 67, heightCm: 160, currentWeight: 70, goalWeight: 70, activity: 'low', mode: 'maintain', equipment: EQ({ stove: true }) }),
    budget: 800, hungryRate: 0, openness: 0.45, shopsAzbuka: true, assembles: true,
    schedule: [{ meal: 'breakfast', h: 9, m: 30, p: 0.95 }, { meal: 'lunch', h: 13, m: 30, p: 0.9 }, { meal: 'snack', h: 16, m: 30, p: 0.5 }, { meal: 'dinner', h: 18, m: 30, p: 0.9 }],
    likes: /каш|суп|щи|творог|рыб|треск|котлет|овощ|сырник|запеканк|кефир|яблок|гречк/i,
    dislikes: /остр|чили|кимчи|том ям|карри|суши|ролл|поке|тартар|кесадиль|буррито|по-корейски/i,
    own: {
      breakfast: [[['av-276611', 300]], [['av-282934', 150]]],
      lunch: [[['av-460275', 270], ['av-304562', 140]], [['av-250319', 280]]],
      dinner: [[['av-334460', 250]], [['av-249780', 290]]],
      snack: [[['av-242090', 200]], [['gen-apple', 180]]],
    },
    venues: [],
    // Дома: открытый кефир без срока, творожная запеканка, у которой срок кончается завтра, яблоки
    startStock: [['av-242090', 500, null], ['av-282934', 300, 1], ['gen-apple', 360, 6]],
  },
  {
    id: 'B5-vegetarian', title: 'Вегетарианка',
    profile: prof({ sex: 'female', age: 35, heightCm: 170, currentWeight: 64, goalWeight: 64, activity: 'moderate', mode: 'maintain', diet: ['вегетарианское'] }),
    budget: 1200, hungryRate: 0.05, openness: 0.6, shopsAzbuka: true, assembles: true,
    schedule: [{ meal: 'breakfast', h: 9, m: 0, p: 0.9 }, { meal: 'lunch', h: 14, m: 0, p: 0.9 }, { meal: 'snack', h: 17, m: 0, p: 0.55 }, { meal: 'dinner', h: 20, m: 0, p: 0.9 }],
    likes: /сыр|овощ|паст|хумус|гриб|творог|каш|салат|тыкв|чечевиц|фасол|лазань|сырник|моцарелл/i,
    dislikes: /хлебц|чипс/i,
    own: {
      breakfast: [[['av-276615', 300]], [['av-305076', 140], ['gen-apple', 180]]],
      lunch: [[['av-216647', 300]], [['av-247369', 300], ['av-354806', 150]]],
      dinner: [[['av-329506', 300]], [['av-279295', 250], ['av-403342', 200]]],
      snack: [[['av-377530', 100], ['gen-carrot', 100]], [['gen-apple', 180]]],
    },
    venues: [{ dow: [5], venue: 'm2', meal: 'dinner' }],
    startStock: [['gen-cucumber', 200, 4], ['gen-tomato', 300, 4]],
  },
  {
    id: 'B6-cafe-goer', title: 'Часто ест в кафе и ресторанах',
    profile: prof({ sex: 'male', age: 45, heightCm: 178, currentWeight: 88, goalWeight: 82, activity: 'moderate', mode: 'lose' }),
    budget: 2500, hungryRate: 0.1, openness: 0.6, shopsAzbuka: true, assembles: false,
    schedule: [{ meal: 'breakfast', h: 9, m: 0, p: 0.7 }, { meal: 'lunch', h: 13, m: 30, p: 0.95 }, { meal: 'snack', h: 17, m: 0, p: 0.3 }, { meal: 'dinner', h: 20, m: 30, p: 0.9 }],
    likes: /бургер|паст|салат|суп|куриц|боул|сырник|омлет|цезар|стейк|рыб/i,
    dislikes: /печень|язык|холодец|тофу/i,
    own: {
      breakfast: [[['av-391949', 190]], [['av-582126', 150]]],
      lunch: [[['av-465337', 250]]],
      dinner: [[['av-465337', 250]], [['av-547654', 200]], [['av-497908', 270]]],
      snack: [[['gen-banana', 120]]],
    },
    venues: [
      { dow: [1, 3], venue: 'karavaevy', meal: 'lunch' }, { dow: [2, 4], venue: 'vkusnoitochka', meal: 'lunch' },
      { dow: [5], venue: 'm2', meal: 'lunch' }, { dow: [5, 6], venue: 'm2', meal: 'dinner' }, { dow: [0], venue: 'karavaevy', meal: 'breakfast' },
    ],
    startStock: [],
  },
  {
    id: 'B7-home-assembly', title: 'Собирает простую еду дома',
    profile: prof({ sex: 'female', age: 40, heightCm: 168, currentWeight: 72, goalWeight: 66, activity: 'moderate', mode: 'lose', equipment: EQ({ stove: true }) }),
    budget: 900, hungryRate: 0.05, openness: 0.5, shopsAzbuka: true, assembles: true,
    schedule: [{ meal: 'breakfast', h: 8, m: 0, p: 0.95 }, { meal: 'lunch', h: 13, m: 0, p: 0.9 }, { meal: 'snack', h: 16, m: 0, p: 0.5 }, { meal: 'dinner', h: 19, m: 0, p: 0.95 }],
    likes: /яйц|омлет|сыр|помидор|огур|куриц|гречк|творог|йогурт|хлеб|яблок|салат/i,
    dislikes: /десерт|торт|пирожн|сладк/i,
    own: {
      breakfast: [[['ref-egg-boiled', 110], ['ref-bread-rye', 60], ['ref-cucumber-raw', 100]], [['ref-cottage-cheese-4', 180], ['ref-apple-raw', 150]]],
      lunch: [[['ref-chicken-breast-boiled', 150], ['ref-buckwheat-boiled', 200], ['ref-tomato-raw', 120]]],
      dinner: [[['ref-omelet', 200], ['ref-cucumber-raw', 150]], [['ref-bread-rye', 60], ['ref-cheese-gouda', 40], ['ref-tomato-raw', 120]]],
      snack: [[['ref-yogurt-greek', 150]], [['ref-apple-raw', 150]]],
    },
    venues: [],
    startStock: [['ref-egg-boiled', 330, 6], ['ref-bread-rye', 400, 4], ['ref-cheese-gouda', 200, 10], ['ref-tomato-raw', 480, 4], ['ref-cucumber-raw', 400, 5],
      ['ref-chicken-breast-boiled', 300, 2], ['ref-buckwheat-boiled', 400, 2], ['ref-yogurt-greek', 300, 6], ['ref-apple-raw', 450, 10], ['ref-cottage-cheese-4', 360, 4]],
    restock: { every: 3, items: [['ref-egg-boiled', 330, 6], ['ref-tomato-raw', 480, 4], ['ref-cucumber-raw', 400, 5], ['ref-chicken-breast-boiled', 300, 2], ['ref-buckwheat-boiled', 400, 2], ['ref-yogurt-greek', 300, 6], ['ref-cottage-cheese-4', 360, 4], ['ref-bread-rye', 400, 4]] },
  },
  {
    id: 'B8-no-azbuka', title: 'Никогда не покупает в «Азбуке вкуса»',
    profile: prof({ sex: 'male', age: 52, heightCm: 175, currentWeight: 86, goalWeight: 86, activity: 'moderate', mode: 'maintain', equipment: EQ({ stove: true, oven: true }) }),
    budget: 1000, hungryRate: 0.1, openness: 0.6, shopsAzbuka: false, assembles: true,
    schedule: [{ meal: 'breakfast', h: 8, m: 0, p: 0.9 }, { meal: 'lunch', h: 13, m: 0, p: 0.9 }, { meal: 'snack', h: 17, m: 0, p: 0.3 }, { meal: 'dinner', h: 19, m: 30, p: 0.95 }],
    likes: /голубц|тефтел|курин|куриц|картоф|гречк|каш|кефир|банан|яйц|омлет|макарон|сыр/i,
    dislikes: /авокадо|киноа|хумус|тофу|суши/i,
    own: {
      breakfast: [[['ref-oatmeal-water', 250], ['ref-banana-raw', 120]], [['ref-omelet', 200], ['ref-bread-white', 50]]],
      lunch: [[['ref-dish-cabbage-rolls', 300]], [['ref-chicken-roasted', 180], ['ref-potato-boiled', 200]]],
      dinner: [[['ref-dish-meatballs-sauce', 250], ['ref-buckwheat-boiled', 180]], [['ref-pasta-boiled', 220], ['ref-cheese-gouda', 30]]],
      snack: [[['ref-kefir-1', 250]], [['ref-banana-raw', 120]]],
    },
    venues: [],
    startStock: [['ref-oatmeal-water', 500, 2], ['ref-banana-raw', 480, 5], ['ref-dish-cabbage-rolls', 600, 3], ['ref-chicken-roasted', 360, 3], ['ref-potato-boiled', 400, 3],
      ['ref-dish-meatballs-sauce', 500, 3], ['ref-buckwheat-boiled', 360, 3], ['ref-kefir-1', 1000, 7], ['ref-cheese-gouda', 200, 14], ['ref-pasta-boiled', 440, 2], ['ref-bread-white', 400, 4], ['ref-omelet', 200, 1]],
    restock: { every: 3, items: [['ref-oatmeal-water', 500, 2], ['ref-banana-raw', 480, 5], ['ref-dish-cabbage-rolls', 600, 3], ['ref-chicken-roasted', 360, 3], ['ref-potato-boiled', 400, 3], ['ref-dish-meatballs-sauce', 500, 3], ['ref-buckwheat-boiled', 360, 3], ['ref-pasta-boiled', 440, 2], ['ref-omelet', 200, 1]] },
  },
];
