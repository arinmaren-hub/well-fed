// Вымышленный тестовый профиль (не данные реального пользователя).
import { catalogProducts } from '../data/catalog';
import { emptyData } from '../domain/data';
import { emptyPrefs } from '../domain/prefs';
import type { AppData, Profile } from '../domain/types';
import type { Ctx } from '../recommend/engine';

export const TODAY = '2026-03-10';

export function testProfile(over: Partial<Profile> = {}): Profile {
  return {
    name: '', sex: 'male', age: 35, heightCm: 178, startWeight: 100, currentWeight: 100, goalWeight: 80, activity: 'moderate', mode: 'lose',
    calorieTarget: 2000, proteinMin: 130, proteinMax: 150, fatTarget: 65, fiberTarget: 30, mealsPerDay: 3, snacks: true,
    allergies: [], dislikes: [], diet: [], milestones: [95, 90, 85, 80], whoopAvgKcal: null,
    equipment: { fridge: true, airfryer: true, microwave: false, stove: false, oven: false, freezer: false },
    ...over,
  };
}

export function testData(over: Partial<AppData> = {}): AppData {
  return { ...emptyData(), profile: testProfile(), settings: { theme: 'system', onboarded: true }, ...over };
}

export function testCtx(d: AppData = testData(), hour = 13): Ctx {
  return { products: [...catalogProducts(), ...d.userProducts], profile: d.profile!, prefs: d.prefs ?? emptyPrefs(), diary: d.diary, fridge: d.fridge, today: TODAY, hour };
}

export const find = (id: string) => catalogProducts().find((p) => p.id === id)!;
