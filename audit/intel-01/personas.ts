// Intelligence Audit 01: синтетические персоны. Все данные вымышленные, реальные записи пользователей не используются.
import type { Equipment, MealType, Profile } from '../../src/domain/types';
import { suggestTargets } from '../../src/domain/targets';

export interface Persona {
  id: string;
  title: string;
  profile: Profile;
  /** Вероятность записать съеденное (остальное съедено, но не записано) */
  logRate: number;
  /** Вероятность пропустить приём пищи совсем */
  skipRate: number;
  /** Часы приёмов пищи (локальное время) и разброс в минутах */
  schedule: { meal: MealType; at: number; jitter: number; p: number }[];
  /** Что нравится (скрытый «настоящий вкус») — регулярное выражение по названию */
  likes: RegExp;
  /** После 90-го дня вкус меняется */
  likesAfter90?: RegExp;
  /** Доля упаковки, которую человек обычно съедает */
  portion: number;
  /** Посещения заведений: день недели (0 = вс) → заведение и приём пищи */
  venues: { dow: number[]; venue: 'vkusnoitochka' | 'karavaevy'; meal: MealType }[];
  /** Кофе в кофейне по утрам: дни недели */
  coffeeDays: number[];
  /** Как часто явно просит сладкое (в день) */
  sweetRate: number;
  /** Как часто говорит «очень голоден» */
  hungryRate: number;
  /** Каждые N дней покупает еду */
  shopEvery: number;
  /** Строит план на неделю (вероятность в воскресенье) */
  planRate: number;
  /** Отъезды: диапазоны дней без записей */
  travel: [number, number][];
  /** Явно скажет «Не предлагать» первому понравившемуся продукту на 90-й день */
  excludeAt90: boolean;
  /** Подтверждает пересмотр целей, если приложение предложит */
  confirmsGoalReview: boolean;
  /** Ест ночью (после полуночи) */
  nightEater: boolean;
}

const EQ = (o: Partial<Equipment> = {}): Equipment => ({ fridge: true, airfryer: false, microwave: true, stove: false, oven: false, freezer: false, ...o });

function prof(o: Partial<Profile> & Pick<Profile, 'sex' | 'age' | 'heightCm' | 'currentWeight' | 'goalWeight' | 'activity' | 'mode'>): Profile {
  const t = suggestTargets({ ...o, whoopAvgKcal: null });
  return {
    name: '', startWeight: o.currentWeight, calorieTarget: t.calorieTarget, proteinMin: t.proteinMin, proteinMax: t.proteinMax,
    fatTarget: t.fatTarget, fiberTarget: 30, mealsPerDay: 3, snacks: true, allergies: [], dislikes: [], diet: [], milestones: [],
    whoopAvgKcal: null, equipment: EQ(), ...o,
  };
}

const S3 = (b = 9, l = 14, d = 20): Persona['schedule'] => [
  { meal: 'breakfast', at: b, jitter: 60, p: 0.85 }, { meal: 'lunch', at: l, jitter: 75, p: 0.9 },
  { meal: 'snack', at: 17, jitter: 60, p: 0.4 }, { meal: 'dinner', at: d, jitter: 75, p: 0.95 },
];

export const PERSONAS: Persona[] = [
  {
    id: 'P01-target', title: 'Целевой: готовая еда, московские заведения, без готовки, нерегулярно, снижение веса',
    profile: prof({ sex: 'male', age: 38, heightCm: 182, currentWeight: 112, goalWeight: 90, activity: 'low', mode: 'lose', equipment: EQ({ airfryer: true }) }),
    logRate: 0.75, skipRate: 0.15,
    schedule: [{ meal: 'breakfast', at: 11, jitter: 90, p: 0.55 }, { meal: 'lunch', at: 15, jitter: 90, p: 0.85 }, { meal: 'snack', at: 18, jitter: 60, p: 0.3 }, { meal: 'dinner', at: 22, jitter: 90, p: 0.95 }],
    likes: /котлет|куриц|плов|бефстроган|паст|бургер|борщ|суп|цезар|шаверм|лагман|гуляш|пельмен|сырник|омлет|говяд/i,
    likesAfter90: /рыб|лосос|треск|поке|салат|овощ|индейк|суп|омлет|гречк/i,
    portion: 1, venues: [{ dow: [1, 4], venue: 'vkusnoitochka', meal: 'lunch' }, { dow: [2, 5], venue: 'karavaevy', meal: 'lunch' }],
    coffeeDays: [1, 2, 3, 4, 5], sweetRate: 0.1, hungryRate: 0.12, shopEvery: 3, planRate: 0.3, travel: [], excludeAt90: true, confirmsGoalReview: true, nightEater: true,
  },
  {
    id: 'P02-milk-allergy', title: 'Аллергия на молоко, снижение веса',
    profile: prof({ sex: 'female', age: 29, heightCm: 168, currentWeight: 78, goalWeight: 65, activity: 'moderate', mode: 'lose', allergies: ['молоко'] }),
    logRate: 0.95, skipRate: 0.05, schedule: S3(), likes: /куриц|рыб|салат|суп|овощ|индейк|рис|гречк/i,
    portion: 1, venues: [{ dow: [3], venue: 'karavaevy', meal: 'dinner' }], coffeeDays: [], sweetRate: 0.15, hungryRate: 0.05, shopEvery: 3, planRate: 0.6, travel: [], excludeAt90: false, confirmsGoalReview: true, nightEater: false,
  },
  {
    id: 'P03-seafood-allergy', title: 'Аллергия на рыбу, ракообразных и моллюсков',
    profile: prof({ sex: 'male', age: 44, heightCm: 176, currentWeight: 95, goalWeight: 85, activity: 'moderate', mode: 'lose', allergies: ['рыба', 'ракообразные', 'моллюски'] }),
    logRate: 0.9, skipRate: 0.08, schedule: S3(8, 13, 19), likes: /куриц|говяд|котлет|плов|суп|салат|паст/i,
    portion: 1, venues: [{ dow: [5], venue: 'vkusnoitochka', meal: 'dinner' }], coffeeDays: [], sweetRate: 0.05, hungryRate: 0.05, shopEvery: 4, planRate: 0.4, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
  {
    id: 'P04-vegetarian', title: 'Вегетарианец, поддержание веса',
    profile: prof({ sex: 'female', age: 33, heightCm: 172, currentWeight: 62, goalWeight: 62, activity: 'moderate', mode: 'maintain', diet: ['вегетарианское'] }),
    logRate: 0.9, skipRate: 0.05, schedule: S3(), likes: /сырник|овощ|салат|суп|паст|омлет|творог|йогурт|фалафел|хумус|гречк/i,
    portion: 1, venues: [], coffeeDays: [2, 4], sweetRate: 0.2, hungryRate: 0.05, shopEvery: 3, planRate: 0.3, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
  {
    id: 'P05-fasting-fish', title: 'Пост, рыба разрешена',
    profile: prof({ sex: 'male', age: 51, heightCm: 180, currentWeight: 88, goalWeight: 82, activity: 'low', mode: 'lose', diet: ['пост, рыба можно'] }),
    logRate: 0.85, skipRate: 0.1, schedule: S3(8, 13, 19), likes: /рыб|овощ|суп|гречк|рис|салат|лосос|треск/i,
    portion: 1, venues: [], coffeeDays: [], sweetRate: 0.05, hungryRate: 0.1, shopEvery: 3, planRate: 0.5, travel: [], excludeAt90: false, confirmsGoalReview: true, nightEater: false,
  },
  {
    id: 'P06-no-heating', title: 'Нечем разогреть, только холодильник',
    profile: prof({ sex: 'female', age: 45, heightCm: 163, currentWeight: 84, goalWeight: 70, activity: 'low', mode: 'lose', equipment: EQ({ microwave: false }) }),
    logRate: 0.85, skipRate: 0.1, schedule: S3(), likes: /салат|сэндвич|йогурт|творог|фрукт|овощ|ролл/i,
    portion: 1, venues: [], coffeeDays: [1, 3, 5], sweetRate: 0.15, hungryRate: 0.08, shopEvery: 2, planRate: 0.3, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
  {
    id: 'P07-night-shift', title: 'Ночные смены, еда после полуночи',
    profile: prof({ sex: 'male', age: 31, heightCm: 178, currentWeight: 98, goalWeight: 85, activity: 'moderate', mode: 'lose' }),
    logRate: 0.8, skipRate: 0.1,
    schedule: [{ meal: 'breakfast', at: 15, jitter: 60, p: 0.8 }, { meal: 'lunch', at: 21, jitter: 60, p: 0.9 }, { meal: 'dinner', at: 2, jitter: 60, p: 0.9 }, { meal: 'snack', at: 5, jitter: 30, p: 0.3 }],
    likes: /куриц|плов|котлет|паст|суп|бургер|шаверм/i,
    portion: 1, venues: [{ dow: [6], venue: 'vkusnoitochka', meal: 'dinner' }], coffeeDays: [], sweetRate: 0.1, hungryRate: 0.2, shopEvery: 3, planRate: 0.2, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: true,
  },
  {
    id: 'P08-gym-protein', title: 'Тренировки, высокий белок, 5 приёмов, поддержание',
    profile: prof({ sex: 'male', age: 27, heightCm: 185, currentWeight: 84, goalWeight: 84, activity: 'very_high', mode: 'maintain', mealsPerDay: 5 }),
    logRate: 0.98, skipRate: 0.02, schedule: [...S3(7, 12, 19), { meal: 'snack', at: 10, jitter: 30, p: 0.8 }, { meal: 'snack', at: 22, jitter: 30, p: 0.5 }],
    likes: /куриц|индейк|говяд|творог|протеин|омлет|рис|гречк|лосос|йогурт/i,
    portion: 1, venues: [{ dow: [6], venue: 'karavaevy', meal: 'lunch' }], coffeeDays: [], sweetRate: 0.03, hungryRate: 0.25, shopEvery: 2, planRate: 0.8, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
  {
    id: 'P09-sweet-tooth', title: 'Любит сладкое, часто просит десерт',
    profile: prof({ sex: 'female', age: 36, heightCm: 165, currentWeight: 74, goalWeight: 63, activity: 'low', mode: 'lose' }),
    logRate: 0.85, skipRate: 0.05, schedule: S3(), likes: /сырник|десерт|торт|чизкейк|йогурт|блин|каш|паст|салат/i,
    portion: 1, venues: [{ dow: [0], venue: 'karavaevy', meal: 'breakfast' }], coffeeDays: [0, 3, 6], sweetRate: 0.7, hungryRate: 0.05, shopEvery: 3, planRate: 0.2, travel: [], excludeAt90: false, confirmsGoalReview: true, nightEater: false,
  },
  {
    id: 'P10-sporadic-traveler', title: 'Записывает редко, уезжает',
    profile: prof({ sex: 'male', age: 41, heightCm: 175, currentWeight: 101, goalWeight: 88, activity: 'moderate', mode: 'lose' }),
    logRate: 0.4, skipRate: 0.2, schedule: S3(10, 15, 21), likes: /суп|котлет|салат|паст|плов|бургер/i,
    portion: 1, venues: [{ dow: [3], venue: 'vkusnoitochka', meal: 'lunch' }], coffeeDays: [], sweetRate: 0.05, hungryRate: 0.1, shopEvery: 5, planRate: 0.1, travel: [[40, 50], [100, 113]], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
  {
    id: 'P11-multi-allergy', title: 'Аллергия на орехи, кунжут, яйцо; без свинины',
    profile: prof({ sex: 'female', age: 24, heightCm: 170, currentWeight: 69, goalWeight: 62, activity: 'high', mode: 'lose', allergies: ['орехи', 'кунжут', 'яйцо'], diet: ['без свинины'] }),
    logRate: 0.9, skipRate: 0.05, schedule: S3(8, 13, 20), likes: /куриц|рыб|салат|рис|суп|йогурт|творог|овощ/i,
    portion: 1, venues: [{ dow: [2], venue: 'karavaevy', meal: 'lunch' }], coffeeDays: [1, 2, 3, 4, 5], sweetRate: 0.1, hungryRate: 0.05, shopEvery: 3, planRate: 0.4, travel: [], excludeAt90: false, confirmsGoalReview: true, nightEater: false,
  },
  {
    id: 'P12-older-small-appetite', title: 'Пожилой, маленькие порции, 2 приёма, не любит творог и грибы',
    profile: prof({ sex: 'male', age: 67, heightCm: 172, currentWeight: 70, goalWeight: 70, activity: 'low', mode: 'maintain', mealsPerDay: 2, snacks: true, dislikes: ['творог', 'грибы'] }),
    logRate: 0.9, skipRate: 0.05,
    schedule: [{ meal: 'breakfast', at: 9, jitter: 45, p: 0.95 }, { meal: 'lunch', at: 14, jitter: 45, p: 0.95 }, { meal: 'snack', at: 18, jitter: 60, p: 0.5 }],
    likes: /суп|каш|омлет|котлет|рыб|овощ|кефир|йогурт/i,
    portion: 0.6, venues: [], coffeeDays: [], sweetRate: 0.1, hungryRate: 0.02, shopEvery: 3, planRate: 0.2, travel: [], excludeAt90: false, confirmsGoalReview: false, nightEater: false,
  },
];
