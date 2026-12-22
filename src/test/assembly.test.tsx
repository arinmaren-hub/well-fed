// 1.32.0: «Собрать самому» (раздел 15–16; сценарии M-подбор, R). Только из того, что подтверждённо дома; добавки по желанию.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { addToFridge } from '../domain/fridge';
import { addToPantry, homeStock, setPantryStatus } from '../domain/pantry';
import { saveDish } from '../domain/dishes';
import { assemblyDraft, assemblyIdeas, dishIdea } from '../recommend/assembly';
import { AssemblySection } from '../ui/Assembly';
import { testData } from './fixtures';
import type { AppData, Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const all: Product[] = [...catalogProducts(), ...referenceProducts()];
const find = (id: string) => all.find((p) => p.id === id);
const R = (id: string) => find(id)!;
const TODAY = '2026-12-11';
const lot = (fr: AppData['fridge'], id: string, g: number, exp = '2027-12-20') => addToFridge(fr, { ...R(id), packageWeight: g }, 1, '2026-12-10', exp);
const have = (d: AppData, ids: string[]) => ids.reduce((x, id) => setPantryStatus(addToPantry(x, id, TODAY), id, 'have', find), d);
const kitchen = () => have(testData({ fridge: ['ref-chicken-roasted', 'ref-tomato-raw', 'ref-parmesan', 'ref-croutons-plain'].reduce((fr, id) => lot(fr, id, 300), [] as AppData['fridge']) }), ['ref-mustard-smooth', 'ref-olive-oil', 'ref-honey', 'ref-soy-sauce']);
const ideasOf = (d: AppData, meal: 'lunch' | 'breakfast' | 'snack' | 'dinner' = 'lunch') => assemblyIdeas(homeStock(d, find, TODAY), find, meal, TODAY, d.tastePairs);

describe('Что можно собрать', () => {
  it('курица, помидоры, пармезан, сухарики дома + горчица и масло «Всегда дома» → салат с курицей; добавки только по желанию', () => {
    const salad = ideasOf(kitchen()).find((i) => i.tpl.id === 'chicken-salad')!;
    expect(salad.base.map((b) => b.p.id)).toEqual(['ref-chicken-roasted', 'ref-tomato-raw']);
    expect(salad.adds.map((a) => a.add.id)).toEqual(expect.arrayContaining(['parmesan', 'croutons', 'mustard-oil', 'oil']));
    expect(assemblyDraft(salad, [], { data: kitchen() })).toHaveLength(2);
    expect(assemblyDraft(salad, ['mustard-oil'], { data: kitchen() }).map((d) => d.product!.id)).toEqual(['ref-chicken-roasted', 'ref-tomato-raw', 'ref-mustard-smooth', 'ref-olive-oil']);
  });
  it('нет овоща — салат не предлагается и не «докупается»', () => {
    const d = { ...kitchen(), fridge: kitchen().fridge.filter((f) => f.productId !== 'ref-tomato-raw') };
    expect(ideasOf(d).some((i) => i.tpl.id === 'chicken-salad')).toBe(false);
  });
  it('из одних отметок «Всегда дома» ничего не собирается', () => {
    const d = have(testData(), ['ref-chicken-roasted', 'ref-tomato-raw', 'ref-cottage-cheese-4']);
    expect(ideasOf(d)).toEqual([]);
    expect(ideasOf(d, 'breakfast')).toEqual([]);
  });
  it('много приправ дома: творог остаётся творогом, мёд не добавляется сам (R)', () => {
    const d = { ...kitchen(), fridge: lot(kitchen().fridge, 'ref-cottage-cheese-4', 300) };
    const t = ideasOf(d, 'breakfast').find((i) => i.tpl.id === 'tvorog')!;
    expect(t.base.map((b) => b.p.id)).toEqual(['ref-cottage-cheese-4']);
    expect(assemblyDraft(t, [], { data: d })).toHaveLength(1);
    expect(t.adds.map((a) => a.add.id)).toContain('honey');
  });
  it('просроченное не используется; скоро истекающее — первым', () => {
    let fr = lot([], 'ref-chicken-roasted', 300, '2026-12-01');
    fr = lot(fr, 'ref-tomato-raw', 300);
    expect(ideasOf(testData({ fridge: fr })).some((i) => i.tpl.id === 'chicken-salad')).toBe(false);
    const soon = testData({ fridge: lot(lot(lot(lot([], 'ref-chicken-roasted', 300, '2026-12-12'), 'ref-tomato-raw', 300), 'ref-parmesan', 200), 'ref-cottage-cheese-4', 300) });
    expect(ideasOf(soon, 'snack').length + ideasOf(soon, 'lunch').length).toBeGreaterThan(0);
    expect(ideasOf(soon)[0].tpl.id).toBe('chicken-salad');
    expect(ideasOf(soon)[0].soon).toBe(true);
  });
  it('выбранная раньше добавка — первой в списке, но не выбрана заранее', () => {
    const d = { ...kitchen(), tastePairs: { 'chicken-salad|sour-cream': { n: 3, at: TODAY } } };
    const withSour = { ...d, fridge: lot(d.fridge, 'ref-sour-cream-20', 200) };
    const salad = ideasOf(withSour).find((i) => i.tpl.id === 'chicken-salad')!;
    expect(salad.adds[0].add.id).toBe('sour-cream');
    expect(assemblyDraft(salad, [], { data: d })).toHaveLength(2);
  });
});

describe('Твоё блюдо из того, что дома', () => {
  it('все продукты дома — предлагается; чего-то нет — нет', () => {
    const d = saveDish(kitchen(), 'Мой салат', [{ productId: 'ref-chicken-roasted', optId: 'g', count: 100, grams: 100 }, { productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]);
    expect(dishIdea(homeStock(d, find, TODAY), d.dishes, TODAY)?.name).toBe('Мой салат');
    const d2 = saveDish(kitchen(), 'Мой бутерброд', [{ productId: 'ref-chicken-roasted', optId: 'g', count: 100, grams: 100 }, { productId: 'ref-cucumber-raw', optId: 'piece', count: 1, grams: 100 }]);
    expect(dishIdea(homeStock(d2, find, TODAY), d2.dishes, TODAY)).toBeNull();
  });
});

describe('Интерфейс', () => {
  // Остатки в холодильнике датированы TODAY: без фиксированных часов они «портятся», когда настоящая дата уходит вперёд.
  afterEach(() => vi.useRealTimers());
  it('выбрать «заправка» → «Съедено» → проверка → запись: списание из холодильника, вкус в контексте; отмена убирает и вкус', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T13:00:00`));
    render(<StoreProvider initial={kitchen()}><Probe /><AssemblySection meal="lunch" /></StoreProvider>);
    const card = screen.getAllByTestId('assembly-idea').find((c) => /Салат с курицей/.test(c.textContent ?? ''))!;
    fireEvent.click(within(card).getByRole('button', { name: 'заправка: горчица и масло' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Съедено' }));
    expect(screen.getAllByTestId('quick-item')).toHaveLength(4);
    const chickenBefore = store.data.fridge.find((f) => f.productId === 'ref-chicken-roasted')!.remainingGrams;
    fireEvent.click(screen.getByTestId('quick-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.diary).toHaveLength(4);
    expect(store.data.fridge.find((f) => f.productId === 'ref-chicken-roasted')!.remainingGrams).toBeLessThan(chickenBefore);
    expect(store.data.tastePairs?.['chicken-salad|mustard-oil']?.n).toBe(1);
    act(() => store.toasts.find((t) => t.text.startsWith('Записала'))!.undo!());
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.tastePairs ?? {}).toEqual({});
  });
});

describe('Хлеб для бутерброда', () => {
  it('сухарики не считаются хлебом: без хлеба бутерброд не предлагается', () => {
    expect(ideasOf(kitchen(), 'snack').some((i) => i.tpl.id === 'sandwich')).toBe(false);
  });
});

describe('1.35.0: новые сборки', () => {
  const at = (ids: [string, number][]) => testData({ fridge: ids.reduce((fr, [id, g]) => lot(fr, id, g), [] as AppData['fridge']) });
  const tpls = (d: AppData, meal: 'lunch' | 'breakfast' | 'snack' | 'dinner') => assemblyIdeas(homeStock(d, find, TODAY), find, meal, TODAY, d.tastePairs, 20).map((i) => i.tpl.id);
  it('язык + огурец = целый обед (мясо с овощами); хрен дома — только добавка', () => {
    const d = have(at([['ref-beef-tongue-boiled', 300], ['ref-cucumber-raw', 300]]), ['ref-horseradish']);
    const idea = assemblyIdeas(homeStock(d, find, TODAY), find, 'lunch', TODAY, {}, 20).find((i) => i.tpl.id === 'cold-meat')!;
    expect(idea.base.map((b) => b.p.id)).toEqual(['ref-beef-tongue-boiled', 'ref-cucumber-raw']);
    expect(idea.adds.map((a) => a.add.id)).toEqual(['horseradish']);
    expect(assemblyDraft(idea, [], { data: d })).toHaveLength(2);
  });
  it('варёные яйца + помидор → «Яйца с овощами»; сырые яйца — нет', () => {
    expect(tpls(at([['ref-egg-boiled', 200], ['ref-tomato-raw', 300]]), 'breakfast')).toContain('egg-veg');
    expect(tpls(at([['ref-egg-raw', 200], ['ref-tomato-raw', 300]]), 'breakfast')).not.toContain('egg-veg');
  });
  it('моцарелла + помидор → капрезе; томатная паста не помидор', () => {
    expect(tpls(at([['ref-mozzarella', 200], ['ref-tomato-raw', 300]]), 'dinner')).toContain('caprese');
    const paste = all.find((p) => /^Томатная паста/.test(p.name));
    if (paste) expect(tpls(at([['ref-mozzarella', 200], [paste.id, 200]]), 'dinner')).not.toContain('caprese');
  });
  it('копчёный лосось + огурец → «Рыба с овощами»', () => {
    expect(tpls(at([['ref-salmon-smoked', 200], ['ref-cucumber-raw', 300]]), 'lunch')).toContain('fish-veg');
  });
  it('готовое горячее из каталога + огурец → «Горячее со свежими овощами»; запечённая курица из справочника — нет', () => {
    const main = catalogProducts().find((p) => p.role === 'main' && !p.needsCooking && !p.venue && /котлет/i.test(p.name))!;
    expect(tpls(at([[main.id, 300], ['ref-cucumber-raw', 300]]), 'dinner')).toContain('ready-main');
    expect(tpls(at([['ref-chicken-roasted', 300], ['ref-cucumber-raw', 300]]), 'dinner')).not.toContain('ready-main');
  });
});
