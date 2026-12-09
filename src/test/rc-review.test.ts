// Ревью RC (после 1.17.3): точечные правки по строкам слепой выборки 163, 178, 215, 255 и перекусам.
import { describe, expect, it } from 'vitest';
import { catalogProducts } from '../data/catalog';
import type { DiaryEntry, Product } from '../domain/types';
import { mealCompatibility, servingOptions, wholeFishPiece } from '../recommend/courses';
import { generateCombos, generateVariants } from '../recommend/engine';
import { testCtx, testData, testProfile, TODAY } from './fixtures';

const P = (re: RegExp) => { const p = catalogProducts().find((x) => re.test(x.name)); if (!p) throw new Error(String(re)); return p; };

describe('перекус: копчёная рыба и тартар без сладких фруктов', () => {
  it.each([
    [/^Тартар из лосося/, /^Груши «Конференс»/],
    [/^Нерка холодного копчения/, /^Арбуз красный резаный/],
    [/^Нерка холодного копчения/, /^Банан, 1 шт/],
  ])('%s + %s — не пара, если подобрано автоматически', (a, b) => {
    expect(mealCompatibility([P(a), P(b)], 'snack').ok).toBe(false);
  });
  it('если оба выбрал человек — не запрещаем', () => {
    const ps = [P(/^Нерка холодного копчения/), P(/^Банан, 1 шт/)];
    expect(mealCompatibility(ps, 'snack', { fixed: new Set(ps.map((p) => p.id)) }).ok).toBe(true);
  });
  it('в подборе перекуса за 20 запусков нет пары «рыбная закуска + сладкий фрукт»', () => {
    const d = testData({ profile: testProfile({}) });
    const idx = new Map(catalogProducts().map((p) => [p.id, p]));
    for (let seed = 0; seed < 20; seed++) for (const c of generateCombos(testCtx(d, 16), { situation: 'snack', meal: 'snack', seed, limit: 5 })) {
      const ps = c.items.map((i) => idx.get(i.productId)!);
      const fish = ps.some((p) => /копчен|тартар|слабосол|малосол/i.test(p.name));
      const fruit = ps.some((p) => p.role === 'fruit' && !/лимон|лайм|грейпфрут/i.test(p.name));
      expect(fish && fruit, ps.map((p) => p.name).join(' + ')).toBe(false);
    }
  });
});

describe('целая рыба: порция — одна рыба (строка 178)', () => {
  it('окунь 2 шт., 650 г: одна рыба и при обычном аппетите, и при сильном голоде', () => {
    const p = P(/^Окунь жареный/);
    expect(wholeFishPiece(p)).toBe(325);
    expect(servingOptions(p)).toEqual([325]);
    expect(servingOptions(p, undefined, true)).toEqual([325]);
  });
  it('филе и стейки не считаются целой рыбой', () => {
    for (const p of catalogProducts().filter((x) => x.category === 'Рыба' && /филе|стейк/i.test(x.name))) expect(wholeFishPiece(p), p.name).toBeNull();
  });
});

describe('перекус: меньше молочного по умолчанию', () => {
  const share = (diary: DiaryEntry[]) => {
    const d = testData({ profile: testProfile({}), diary });
    const idx = new Map(catalogProducts().map((p) => [p.id, p]));
    let n = 0, dairy = 0;
    for (let seed = 0; seed < 20; seed++) for (const c of generateVariants(testCtx(d, 16), { situation: 'snack', meal: 'snack', seed }).variants) {
      n++; if (c.items.some((i) => idx.get(i.productId)?.role === 'dairy')) dairy++;
    }
    return { n, dairy };
  };
  it('после молочного завтрака молочный перекус предлагается реже, но не исчезает принудительно', () => {
    const y = catalogProducts().find((p: Product) => p.role === 'dairy' && /йогурт/i.test(p.name))!;
    const entry = (id: string, time: string): DiaryEntry => ({ id: `e-${time}`, date: TODAY, time, meal: 'breakfast', productId: id, name: y.name, grams: 150, nutrients: { kcal: 120, protein: 6, fat: 3, carbs: 15, fiber: null }, approximate: false, source: 'user' });
    const before = share([]);
    const after = share([entry(y.id, '08:00'), entry(y.id, '08:01')]);
    expect(before.n).toBeGreaterThan(0);
    expect(after.dairy / after.n).toBeLessThanOrEqual(before.dairy / before.n);
    expect(after.dairy / after.n).toBeLessThanOrEqual(0.5);
    expect(before.dairy).toBeGreaterThan(0); // молочное не исключено
  });
});

describe('главная: перекус «по расписанию» не предлагается', () => {
  it('16:30 без записей — нет карточки с перекусом', async () => {
    const { homeCard } = await import('../recommend/homeCard');
    const ctx = testCtx(testData({}), 16);
    const c = homeCard({ ctx, home: undefined, nowMin: 16 * 60 + 30, nowISO: `${TODAY}T16:30:00`, hasFridgeCombo: false, hasRepeat: false, hasCombo: true });
    expect(c?.kind === 'meal' && c.meal === 'snack').toBe(false);
  });
});

describe('пост: блюда со скрытым маслом, яйцом или молоком при неизвестном составе', () => {
  const ok = async (re: RegExp, diet: string) => {
    const { safety } = await import('../recommend/engine');
    const { emptyPrefs } = await import('../domain/prefs');
    return safety(P(re), testProfile({ diet: [diet] }), emptyPrefs()).ok;
  };
  it('ризотто и паста без подтверждённого состава — не в пост', async () => {
    expect(await ok(/^Ризотто с белыми грибами, «Уже Готово»/, 'пост')).toBe(false);
    expect(await ok(/^Паста «Витторио»/, 'пост')).toBe(false);
  });
  it('явно постное и простые овощные супы остаются', async () => {
    expect(await ok(/^Пирожок постный с фасолью/, 'пост')).toBe(true);
    expect(await ok(/^Суп гаспачо, «Уже Готово»/, 'пост')).toBe(true);
    expect(await ok(/^Голубцы постные, «Уже Готово»/, 'пост')).toBe(true);
  });
});
