// 1.21.0: решения по разбору 1.19.5 и по меню 1.20.0 (Арина, 10.12.2026). Объективные регрессии на настоящих функциях
// и текущем каталоге; вкусовые оценки — в docs/REVIEW-DECISIONS.md (примеры для человека), здесь не проверяются.
import todaySrc from '../screens/Today.tsx?raw';
import venueSrc from '../recommend/venueCombo.ts?raw';
import { describe, expect, it, vi } from 'vitest';
import { buyNatural, logCombo } from '../app/actions';
import { backupDue, backupSaved, isIOS, isStandalone, saveBackup } from '../domain/backup';
import { dayBudget, mealBudget } from '../domain/day';
import { addProduce, diaryEntryFor } from '../domain/fridge';
import { naturalPortion, naturalPurchase, produceAmount, produceModel } from '../domain/naturalUnits';
import type { AppData, DiaryEntry, MealType } from '../domain/types';
import { MEAL_SHARE } from '../domain/targets';
import { servingOptions } from '../recommend/courses';
import { generateVariants, productIndex } from '../recommend/engine';
import { chains, comboTips, lineInfo, type LineInfo } from '../recommend/venueCombo';
import { find, testCtx, testData, testProfile, TODAY } from './fixtures';

const prof = testProfile();
const normal = (m: MealType) => prof.calorieTarget * MEAL_SHARE[m] / 1.0;
const ent = (id: string, grams: number, meal: MealType, date = TODAY): DiaryEntry => diaryEntryFor(find(id), grams, date, meal);

describe('P1: калории и белок не «долг»', () => {
  it('1. в 19:00 без записей ужин обычного размера, а не 1,6×', () => {
    const b = dayBudget(prof, [], TODAY, 19);
    const mb = mealBudget(prof, b, 'dinner');
    expect(mb.kcal).toBeLessThanOrEqual(Math.round(normal('dinner') * 1.2));
    expect(mb.kcal).toBeGreaterThanOrEqual(Math.round(normal('dinner') * 0.8));
  });
  it('2. поздний первый записанный приём (обед в 16:30) не раздувается', () => {
    const mb = mealBudget(prof, dayBudget(prof, [], TODAY, 16), 'lunch');
    expect(mb.kcal).toBeLessThanOrEqual(Math.round(normal('lunch') * 1.2));
  });
  it('3. белок на приём реалистичен: не больше ~40 % калорий приёма и не выше доли нижней границы диапазона', () => {
    for (const hour of [9, 13, 19, 21]) for (const m of ['breakfast', 'lunch', 'dinner'] as MealType[]) {
      const mb = mealBudget(prof, dayBudget(prof, [], TODAY, hour), m);
      expect(mb.protein * 4).toBeLessThanOrEqual(mb.kcal * 0.4 + 4);
      expect(mb.protein).toBeLessThanOrEqual(Math.round(prof.proteinMin * MEAL_SHARE[m] * 1.2) + 1);
    }
  });
  it('4. после сытного обеда ужин не урезается ниже обычного коридора', () => {
    const diary = [ent('av-304562', 280, 'breakfast'), ent('av-304562', 280, 'lunch'), ent('av-335027', 300, 'lunch')];
    const mb = mealBudget(prof, dayBudget(prof, diary, TODAY, 19), 'dinner');
    expect(mb.kcal).toBeGreaterThanOrEqual(Math.round(normal('dinner') * 0.8) - 1);
  });
  it('5. настроенная цель по белку не меняется', () => {
    const d = testData();
    mealBudget(d.profile!, dayBudget(d.profile!, [], TODAY, 13), 'lunch');
    expect(d.profile!.proteinMin).toBe(130);
    expect(d.profile!.proteinMax).toBe(150);
  });
  it('6. на главной нет «белка ещё нужно», в кафе нет «Больше белка»', () => {
    expect(todaySrc).not.toMatch(/белка ещё нужно/);
    expect(venueSrc).not.toMatch(/Больше белка:/);
  });
});

describe('P1: порции, а не упаковки', () => {
  it('7. котлеты 280 г, сосиски 240 г, телятина 300 г — половина упаковки, целиком только при сильном голоде', () => {
    for (const id of ['av-304562', 'av-1000379', 'av-335027']) {
      const p = find(id);
      const opts = servingOptions(p);
      expect(opts.every((g) => g <= 200)).toBe(true);
      expect(servingOptions(p, undefined, true)).toContain(p.packageWeight);
    }
  });
  it('8. творог 300 г — 150–200 г за раз', () => {
    expect(servingOptions(find('av-537185')).every((g) => g <= 200)).toBe(true);
  });
  it('9. обычный обед не состоит из целой упаковки белка 240–300 г', () => {
    const { variants } = generateVariants(testCtx(testData(), 13), { situation: 'lunch', meal: 'lunch' });
    const idx = productIndex(testCtx().products);
    const balanced = variants.find((v) => v.tier === 'balanced') ?? variants[0];
    for (const i of balanced.items) {
      const p = idx.get(i.productId)!;
      if (p.role === 'main' && p.packageWeight >= 240 && !/с (гарнир|рис|греч|картоф|овощ|пюре)/i.test(p.name)) expect(i.grams).toBeLessThan(p.packageWeight);
    }
  });
  it('10. перекус: тартар не повторяется третий раз за неделю, если он уже был дважды', () => {
    const diary = [ent('av-564508', 120, 'snack', '2026-03-07'), ent('av-564509', 120, 'snack', '2026-03-09')];
    const { variants } = generateVariants(testCtx(testData({ diary }), 17), { situation: 'snack', meal: 'snack' });
    const first = variants.find((v) => v.tier === 'balanced') ?? variants[0];
    expect(first.items.some((i) => /тартар/i.test(find(i.productId)?.name ?? ''))).toBe(false);
  });
});

describe('Свежие овощи и фрукты: штуками, без взвешивания', () => {
  it('11. классификация по смыслу: фрукты, ягоды, черри, нарезка, листья — да; жареное и заправленное — нет', () => {
    expect(produceModel(find('gen-apple'))?.kind).toBe('piece');
    expect(produceModel(find('av-230700'))?.kind).toBe('handful');
    expect(produceModel(find('av-306971'))?.kind).toBe('piece');
    expect(produceModel(find('av-396353'))?.kind).toBe('portion');
    expect(produceModel(find('av-483936'))?.kind).toBe('portion');
    expect(produceModel(find('av-252418'))).toBeNull(); // баклажаны жареные
    expect(produceModel(find('av-354806'))).toBeNull(); // салат по-гречески
    expect(produceModel(find('av-273501'))).toBeNull(); // овощи на пару, готовое блюдо
  });
  it('12. купили 4 мандарина, съели 1 — дома около 3 мандаринов, а не остаток «пачки»', () => {
    const p = find('gen-mandarin');
    let d: AppData = testData({ fridge: addProduce([], p, TODAY, { pieces: 4 }) });
    d = logCombo(d, [{ productId: p.id, grams: 80 }], 'snack', find, TODAY);
    const left = d.fridge.filter((f) => f.productId === p.id).reduce((s, f) => s + f.remainingGrams, 0);
    expect(produceAmount(p, left)).toBe('3 мандарина');
  });
  it('13. дробные штуки: 3 яблока − половина = 2,5; − 2 = половина', () => {
    const p = find('gen-apple');
    let d: AppData = testData({ fridge: addProduce([], p, TODAY, { pieces: 3 }) });
    d = logCombo(d, [{ productId: p.id, grams: 90 }], 'snack', find, TODAY);
    const left = () => d.fridge.filter((f) => f.productId === p.id).reduce((s, f) => s + f.remainingGrams, 0);
    expect(produceAmount(p, left())).toBe('2,5 яблока');
    d = logCombo(d, [{ productId: p.id, grams: 360 }], 'snack', find, TODAY);
    expect(produceAmount(p, left())).toBe('половина: яблоко');
  });
  it('14. в дневнике и подборе — естественные единицы для всех групп', () => {
    expect(naturalPortion(find('gen-banana'), 120)).toMatch(/^1 банан/);
    expect(naturalPortion(find('av-230700'), 100)).toMatch(/^2 горсти голубики/);
    expect(naturalPortion(find('gen-cucumber-mini'), 75)).toMatch(/^3 мини-огурца/);
    expect(naturalPortion(find('av-396353'), 150)).toMatch(/^половина упаковки/);
  });
  it('15. покупка россыпью из списка покупок — штуками, без выдуманной упаковки', () => {
    const p = find('gen-mandarin');
    const d = buyNatural(testData(), p, 320, 2);
    const lots = d.fridge.filter((f) => f.productId === p.id);
    expect(lots.length).toBe(1);
    expect(produceAmount(p, lots[0].remainingGrams)).toBe('4 мандарина');
    expect(naturalPurchase(p, 320)).toMatch(/^4 мандарина, примерно/);
    expect(naturalPurchase(find('gen-cherry'), 150)).toMatch(/^примерно \d+ г/);
    // Настоящая упаковка (голубика 300 г) остаётся упаковкой
    expect(buyNatural(testData(), find('av-230700'), 100, 1).fridge[0].remainingGrams).toBe(300);
  });
});

describe('Кафе: одна подсказка, без добора ради чисел', () => {
  const vit = chains().find((c) => c.id === 'vkusnoitochka')!;
  it('16. при переборе — только «меньше», без одновременного «добавить»', () => {
    const fries = vit.items.find((i) => /картофель фри/i.test(i.name))!;
    const burger = vit.items.find((i) => i.group === 'Бургеры' && i.variants[0].nutrition)!;
    const lines = [{ itemId: burger.id, v: 0 }, { itemId: fries.id, v: fries.variants.length - 1 }, { itemId: burger.id, v: 0 }].map((l) => lineInfo(vit, l)!) as LineInfo[];
    const tips = comboTips(vit, lines, 500, 40, 'lunch');
    expect(tips.filter((t) => t.add?.length).length).toBe(0);
  });
  it('17. только напиток — никакой еды в подсказках', () => {
    const drink = vit.items.find((i) => i.role === 'drink' && i.variants[0].nutrition)!;
    const tips = comboTips(vit, [lineInfo(vit, { itemId: drink.id, v: 0 })!] as LineInfo[], 700, 45, 'lunch');
    for (const t of tips) for (const a of t.add ?? []) expect(vit.items.find((i) => i.id === a.itemId)!.role).toBe('drink');
  });
});

describe('P1: резервная копия и установка на iPhone', () => {
  const nav = (over: Partial<Navigator>) => ({ userAgent: 'iPhone', maxTouchPoints: 5, ...over }) as Navigator;
  it('18. «Поделиться» с файлом: передано — сохранено; отмена — не сохранено и не ошибка', async () => {
    const d = testData();
    const ok = await saveBackup(d, TODAY, nav({ canShare: () => true, share: vi.fn().mockResolvedValue(undefined) }));
    expect(ok).toBe('shared');
    expect(backupSaved(ok)).toBe(true);
    const abort = Object.assign(new Error('cancel'), { name: 'AbortError' });
    const cancelled = await saveBackup(d, TODAY, nav({ canShare: () => true, share: vi.fn().mockRejectedValue(abort) }));
    expect(cancelled).toBe('cancelled');
    expect(backupSaved(cancelled)).toBe(false);
  });
  it('19. без «Поделиться» — обычное скачивание', async () => {
    const url = URL.createObjectURL; const revoke = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => undefined;
    try { expect(await saveBackup(testData(), TODAY, nav({}))).toBe('downloaded'); } finally { URL.createObjectURL = url; URL.revokeObjectURL = revoke; }
  });
  it('20. установленное приложение и iPhone определяются; предложение копии в файл — раз в месяц, не чаще', () => {
    expect(isStandalone({ navigator: { standalone: true } } as never)).toBe(true);
    expect(isStandalone({ navigator: {}, matchMedia: () => ({ matches: false }) } as never)).toBe(false);
    expect(isIOS(nav({}))).toBe(true);
    expect(isIOS({ userAgent: 'Android', maxTouchPoints: 5 } as Navigator)).toBe(false);
    const d = testData({ settings: { theme: 'system', onboarded: true, lastBackupAt: '2026-03-01' } });
    expect(backupDue(d, '2026-03-20')).toBe(false);
    expect(backupDue(d, '2026-04-01')).toBe(true);
  });
});
