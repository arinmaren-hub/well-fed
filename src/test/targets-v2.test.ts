// 1.46: нормы v2 (решение Арины по пересмотру целей). Формулы, защитные границы, версии и сохранность уже настроенных целей.
import { describe, expect, it } from 'vitest';
import { makeBackup, parseBackup } from '../domain/backup';
import { migrate } from '../domain/data';
import { fiberEstimated } from '../domain/foodGroups';
import { bmiOf, calorieFloor, eer, estimateTdee, formulaOf, loseBlock, maxDeficit, NASEM_EER, referenceWeight, suggestForProfile, suggestTargets, suggestTargetsV1 } from '../domain/targets';
import type { Activity, Product, Profile } from '../domain/types';
import { fastingProteinFactor } from '../recommend/engine';
import { FULL } from './backup-fixture';
import { find, testProfile } from './fixtures';

const P = (over: Partial<Profile>) => testProfile({ whoopAvgKcal: null, ...over });

describe('NASEM 2023: коэффициенты как в первоисточнике', () => {
  it('все 16 уравнений совпадают с таблицей (NASEM 2023, Health Canada)', () => {
    expect(NASEM_EER).toEqual({
      male: { low: [753.07, -10.83, 6.5, 14.1], moderate: [581.47, -10.83, 8.3, 14.94], high: [1004.82, -10.83, 6.52, 15.91], very_high: [-517.88, -10.83, 15.61, 19.11] },
      female: { low: [584.9, -7.01, 5.72, 11.71], moderate: [575.77, -7.01, 6.6, 12.14], high: [710.25, -7.01, 6.54, 12.34], very_high: [511.83, -7.01, 9.07, 12.56] },
    });
  });
  it('пример: женщина 33 года, 166 см, 60 кг, «Умеренно» = 575,77 − 7,01·33 + 6,6·166 + 12,14·60', () => {
    expect(eer(P({ sex: 'female', age: 33, heightCm: 166, currentWeight: 60, activity: 'moderate' }))).toBeCloseTo(575.77 - 7.01 * 33 + 6.6 * 166 + 12.14 * 60, 6);
  });
  it('данные трекера не усредняются с расчётом', () => {
    const p = P({ age: 40 });
    expect(estimateTdee({ ...p, whoopAvgKcal: 4000 } as Profile)).toBe(estimateTdee(p));
    expect(suggestTargets({ ...p, whoopAvgKcal: 4000 })!.calorieTarget).toBe(suggestTargets(p)!.calorieTarget);
  });
});

// Детерминированный перебор профилей вместо случайных: воспроизводимо и покрывает края
function* profiles(): Generator<Profile> {
  const acts: Activity[] = ['low', 'moderate', 'high', 'very_high'];
  for (const sex of ['male', 'female'] as const)
    for (const age of [19, 25, 40, 64, 65, 70, 74, 75, 90])
      for (const heightCm of [145, 160, 175, 195])
        for (const bmi of [17, 18.5, 20, 23, 25, 27, 29.9, 30, 35, 40, 50])
          for (const activity of acts) {
            const w = Math.round(bmi * (heightCm / 100) ** 2 * 10) / 10;
            for (const goal of [w * 0.85, w - 2]) yield P({ sex, age, heightCm, currentWeight: w, startWeight: w, goalWeight: Math.round(goal * 10) / 10, activity, mode: 'lose' });
          }
}

describe('снижение веса: защитные границы', () => {
  it('на всех профилях: не выше расхода, дефицит не больше допустимого, не ниже порога, шаг 50 ккал', () => {
    let lose = 0, total = 0;
    for (const p of profiles()) {
      total++;
      const s = suggestTargets(p)!;
      expect(s.calorieTarget % 50).toBe(0);
      if (s.mode !== 'lose') continue;
      lose++;
      const tdee = estimateTdee(p);
      expect(s.calorieTarget, JSON.stringify(p)).toBeLessThan(tdee);
      expect(tdee - s.calorieTarget, JSON.stringify(p)).toBeLessThanOrEqual(maxDeficit(p.age, tdee) + 1e-9);
      expect(s.calorieTarget, JSON.stringify(p)).toBeGreaterThanOrEqual(calorieFloor(p));
      expect(bmiOf(p.currentWeight, p.heightCm)).toBeGreaterThanOrEqual(18.5);
      expect(bmiOf(p.goalWeight, p.heightCm)).toBeGreaterThanOrEqual(18.5);
      expect(p.age).toBeLessThan(75);
    }
    expect(lose).toBeGreaterThan(500);
    expect(total).toBeGreaterThan(lose);
  });

  it('недовес или целевой вес ниже ИМТ 18,5 — только поддержание', () => {
    const under = suggestTargets(P({ heightCm: 175, currentWeight: 55, goalWeight: 52 }))!;
    expect(under.mode).toBe('maintain');
    expect(under.loseBlocked).toBe('underweight');
    const goalUnder = suggestTargets(P({ heightCm: 175, currentWeight: 62, goalWeight: 55 }))!;
    expect(goalUnder.mode).toBe('maintain');
    expect(goalUnder.loseBlocked).toBe('goalUnderweight');
  });

  it('65+: при обычном весе и при ожирении цель снижения сама не рассчитывается; 75+ — никогда', () => {
    expect(suggestTargets(P({ age: 68, heightCm: 170, currentWeight: 66, goalWeight: 62 }))!.loseBlocked).toBe('olderNormal');
    expect(suggestTargets(P({ age: 68, heightCm: 170, currentWeight: 95, goalWeight: 85 }))!.loseBlocked).toBe('olderObese');
    expect(suggestTargets(P({ age: 78, heightCm: 170, currentWeight: 80, goalWeight: 75 }))!.loseBlocked).toBe('age75');
    const over = suggestTargets(P({ age: 68, heightCm: 170, currentWeight: 80, goalWeight: 75 }))!; // ИМТ 27,7
    expect(over.mode).toBe('lose');
    expect(over.tdee - over.calorieTarget).toBeLessThanOrEqual(300);
  });

  it('маленький малоподвижный человек: цель снижения не выше расхода (ошибка из аудита: 1600 при расходе 1386)', () => {
    const p = P({ age: 60, heightCm: 150, currentWeight: 50, goalWeight: 47, sex: 'female', activity: 'low' });
    const s = suggestTargets(p)!;
    expect(s.calorieTarget).toBeLessThanOrEqual(s.tdee);
    if (s.mode === 'maintain') expect(s.loseBlocked).toBeTruthy();
    expect(loseBlock(P({ age: 70, heightCm: 160, currentWeight: 50, goalWeight: 48, activity: 'low' }))).toBe('olderNormal');
  });

  it('ИМТ ≥ 40 — цифры есть, но с советом обсудить цель с врачом', () => {
    expect(suggestTargets(P({ heightCm: 165, currentWeight: 130, goalWeight: 100, sex: 'female' }))!.adviseDoctor).toBe(true);
  });
});

describe('кому цифры не подставляются', () => {
  it('младше 19 лет и отмеченное особое питание — null, в том числе для старой формулы', () => {
    expect(suggestTargets(P({ age: 18 }))).toBeNull();
    expect(suggestTargets(P({ specialNutrition: true }))).toBeNull();
    expect(suggestForProfile(P({ specialNutrition: true }))).toBeNull();
    expect(suggestForProfile(P({ age: 17, targetsFormula: 2 }))).toBeNull();
  });
});

describe('белок, жиры, клетчатка', () => {
  const s = (over: Partial<Profile>) => suggestTargets(P({ heightCm: 175, currentWeight: 70, goalWeight: 70, mode: 'maintain', ...over }))!;
  it('стартовые диапазоны: 1,0–1,2 / активные 1,2–1,6 / снижение 1,2–1,6 / 65+ 1,0–1,2', () => {
    expect([s({ activity: 'moderate' }).proteinMin, s({ activity: 'moderate' }).proteinMax]).toEqual([70, 85]);
    expect([s({ activity: 'very_high' }).proteinMin, s({ activity: 'very_high' }).proteinMax]).toEqual([85, 110]);
    expect([s({ age: 70, activity: 'high' }).proteinMin, s({ age: 70, activity: 'high' }).proteinMax]).toEqual([70, 85]);
    const lose = suggestTargets(P({ heightCm: 175, currentWeight: 80, goalWeight: 74 }))!; // ИМТ 26,1
    const ref = referenceWeight({ heightCm: 175, currentWeight: 80 });
    expect(lose.mode).toBe('lose');
    expect(lose.proteinMin).toBe(Math.round((ref * 1.2) / 5) * 5);
    expect(lose.proteinMax).toBe(Math.round((ref * 1.6) / 5) * 5);
  });
  it('расчётный вес: до ИМТ 25 — фактический, выше — вес при ИМТ 25 плюс 40 % избытка', () => {
    expect(referenceWeight({ heightCm: 180, currentWeight: 70 })).toBe(70);
    const w25 = 25 * 1.8 ** 2;
    expect(referenceWeight({ heightCm: 180, currentWeight: 130 })).toBeCloseTo(w25 + 0.4 * (130 - w25), 6);
    // ИМТ 48: белок больше не 210–245 г (как в 1.43), а около 90–110 г
    const big = suggestTargets(P({ sex: 'female', age: 45, heightCm: 165, currentWeight: 130, goalWeight: 130, activity: 'low', mode: 'maintain' }))!;
    expect(big.proteinMax).toBeLessThan(120);
  });
  it('жиры в пределах 20–35 % калорий; клетчатка 14 г на 1000 ккал в пределах 25–35 г', () => {
    for (const p of profiles()) {
      const t = suggestTargets(p)!;
      expect(t.fatTarget * 9).toBeGreaterThanOrEqual(t.calorieTarget * 0.2 - 45);
      expect(t.fatTarget * 9).toBeLessThanOrEqual(t.calorieTarget * 0.35 + 45);
      expect(t.fiberTarget).toBe(Math.min(35, Math.max(25, Math.round((14 * t.calorieTarget) / 1000))));
    }
  });
  it('пост больше не снижает цель по белку', () => {
    expect(fastingProteinFactor(P({ diet: ['пост'] }))).toBe(1);
    expect(fastingProteinFactor(P({ diet: ['пост, рыба можно'] }))).toBe(1);
  });
});

describe('уже настроенные цели не меняются', () => {
  const legacy = () => { const d: any = JSON.parse(JSON.stringify(FULL)); delete d.profile.targetsFormula; delete d.profile.specialNutrition; return d; };
  it('профиль без версии после загрузки: цели те же, формула считается старой', () => {
    const old = legacy();
    const d = migrate(old);
    for (const k of ['calorieTarget', 'proteinMin', 'proteinMax', 'fatTarget', 'fiberTarget', 'mode', 'goalWeight'] as const) expect(d.profile![k]).toEqual(old.profile[k]);
    expect(d.profile!.targetsFormula).toBeUndefined();
    expect(formulaOf(d.profile!)).toBe(1);
    // пересмотр по весу сравнивает по той же формуле, по которой цели были настроены
    expect(suggestForProfile(d.profile!)).toEqual(suggestTargetsV1(d.profile!));
  });
  it('резервная копия: версия формулы и отметка сохраняются; битые значения отбрасываются без потери целей', () => {
    const r = parseBackup(JSON.stringify(makeBackup(FULL)));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.profile!.targetsFormula).toBe(2);
    expect(r.data.profile!.specialNutrition).toBe(false);
    const bad: any = legacy();
    bad.profile.targetsFormula = 'новая';
    bad.profile.specialNutrition = 'да';
    const r2 = parseBackup(JSON.stringify(makeBackup(bad)));
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.data.profile!.targetsFormula).toBeUndefined();
    expect(r2.data.profile!.specialNutrition).toBeUndefined();
    expect(r2.data.profile!.calorieTarget).toBe(FULL.profile!.calorieTarget);
    expect(r2.data.profile!.proteinMin).toBe(FULL.profile!.proteinMin);
  });
  it('копия из старой версии (без новых полей) восстанавливается, цели прежние', () => {
    const r = parseBackup(JSON.stringify({ ...makeBackup(legacy()), schemaVersion: 1 }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.profile!.calorieTarget).toBe(FULL.profile!.calorieTarget);
  });
});

describe('происхождение клетчатки на экране', () => {
  it('справочное значение — оценка, с упаковки — данные производителя', () => {
    expect(fiberEstimated([find('av-230700')])).toBe(true); // голубика, справочник
    const labelled = { ...find('av-230700'), id: 'test-label', store: 'azbuka', per100: { ...find('av-230700').per100, fiber: 3 } } as Product;
    expect(fiberEstimated([labelled])).toBe(false);
  });
});
