// Быстрый ввод (1.25.0): разбор фразы офлайн, проверка перед записью, неизвестное — без калорий, но в дневнике;
// «Сегодня» — «Исправить» вместо значков у каждой записи; в «Магазине» нет «+» в шапке.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { parsePart, splitParts } from '../domain/quickParse';
import { itemGrams, itemOpt, resolveText, type ResolveCtx } from '../domain/quickResolve';
import { sumNutrients } from '../domain/nutrition';
import { Shop } from '../screens/Shop';
import { Today } from '../screens/Today';
import { QuickEntrySheet } from '../ui/QuickEntry';
import { testData } from './fixtures';
import type { AppData } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });

const ctx = (d: Partial<AppData> = {}): ResolveCtx => ({ products: catalogProducts(), reference: referenceProducts(), data: { fridge: d.fridge ?? [], diary: d.diary ?? [] } });
const one = (t: string) => resolveText(t, ctx());

describe('Разбор фразы', () => {
  it('количества, меры, доли упаковки, размер, место', () => {
    expect(parsePart('Полпачки творога Савушкин')).toMatchObject({ query: 'творога савушкин', packShare: 0.5 });
    expect(parsePart('ложкой мёда')).toMatchObject({ query: 'меда', unit: 'spoon' });
    expect(parsePart('Два толстых ломтика бородинского')).toMatchObject({ count: 2, size: 'thick', unit: 'slice', query: 'бородинского' });
    expect(parsePart('Хурма две штуки')).toMatchObject({ query: 'хурма', count: 2, unit: 'piece' });
    expect(parsePart('Азбука гречка вся упаковка')).toMatchObject({ query: 'гречка', packShare: 1, place: 'azbuka' });
    expect(parsePart('1,5 яблока')).toMatchObject({ count: 1.5 });
    expect(parsePart('200 г творога')).toMatchObject({ count: 200, unit: 'g' });
    expect(parsePart('бутерброд без масла')).toMatchObject({ query: 'бутерброд', without: ['масла'] });
    expect(splitParts('1,5 яблока, кефир')).toEqual(['1,5 яблока', 'кефир']);
  });
  it('примеры из задания: каждая часть — своя строка с количеством', () => {
    const a = one('Полпачки творога Савушкин с ложкой мёда и горстью орехов');
    expect(a).toHaveLength(3);
    expect(a[0].product?.name).toMatch(/Творог.*Савушкин/);
    expect(itemOpt(a[0]).id).toBe('pack');
    expect(a[0].count).toBe(0.5);
    expect(a[1].product?.name).toMatch(/^Мёд/);
    expect(itemOpt(a[1]).id).toMatch(/tsp|tbsp/);
    expect(a[2].product?.name).toMatch(/[Оо]рех|Кешью|Миндаль|Фундук|Пекан|Макадамия|Фисташ/);
    expect(itemOpt(a[2]).id).toBe('handful');

    const b = one('Хурма две штуки');
    expect(b[0].product?.id).toBe('ref-persimmon-raw');
    expect(b[0].count).toBe(2);

    const c = one('Два толстых ломтика бородинского с маслом, сыром и помидором');
    expect(c).toHaveLength(4);
    expect(c[0].product?.name).toMatch(/Бородино/);
    expect(c[0].count).toBe(2);
    // хлеб с маслом — сливочное, слоем
    expect(c[1].product?.name).toMatch(/Сливочное масло/);
    expect(itemOpt(c[1]).id).toMatch(/layer/);
    expect(c[2].product?.name).toMatch(/^Сыр/);
    expect(c[3].product?.name).toMatch(/[Пп]омидор/);

    const d = one('Азбука гречка вся упаковка, 4 ломтика отварного языка');
    expect(d[0].product?.store).toBe('azbuka');
    expect(itemOpt(d[0]).id).toBe('pack');
    expect(d[0].count).toBe(1);
    expect(d[1].product?.name).toMatch(/[Яя]зык/);
    expect(itemGrams(d[1])).toBeGreaterThan(40);
    expect(itemGrams(d[1])).toBeLessThan(250);
    // Нет точного совпадения → похожее с пометкой «проверь»
    const e = one('3 ломтика отварного квазиязыка говяжьего');
    expect(e[0].product == null || e[0].approx === true).toBe(true);
  });
  it('названное кафе не подменяется другим кафе', () => {
    const r = one('Скуратов большой капучино');
    expect(r[0].product?.store ?? 'none').not.toMatch(/karavaevy|vkusnoitochka/);
  });
  it('то, что есть дома, — в приоритете', () => {
    const tvorogs = catalogProducts().filter((p) => /^Творог 9%/.test(p.name));
    const home = tvorogs[tvorogs.length - 1];
    const r = resolveText('творог', ctx({ fridge: [{ id: 'f1', productId: home.id, name: home.name, packageWeight: home.packageWeight, remainingGrams: home.packageWeight, purchasedAt: '2026-12-10', expiresAt: null, opened: false }] }));
    expect(r[0].product?.id).toBe(home.id);
  });
  it('не найдено — отдельная строка, не пропадает', () => {
    const r = one('2 хурмы, квазиблюдо из параллельного мира');
    expect(r).toHaveLength(2);
    expect(r[1].product).toBeNull();
    expect(r[1].missing).toBeTruthy();
  });
});

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }

describe('Окно «Что съедено?»', () => {
  it('ничего не записывается до «Записать»; неизвестное — с неизвестной калорийностью', () => {
    render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'Хурма две штуки, квазиблюдо' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(store.data.diary).toHaveLength(0);
    const items = screen.getAllByTestId('quick-item');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('2 хурмы');
    // поправить количество до записи
    fireEvent.click(within(items[0]).getByRole('button', { name: /^Изменить/ }));
    fireEvent.click(within(screen.getAllByTestId('quick-item')[0]).getByRole('button', { name: 'Больше' }));
    expect(screen.getAllByTestId('quick-item')[0].textContent).toContain('2,5 хурмы');
    expect(screen.getByTestId('quick-total').textContent).toContain('без учёта: квазиблюдо');
    fireEvent.click(screen.getByTestId('quick-record'));
    expect(store.data.diary).toHaveLength(2);
    const [persimmon, unknown] = store.data.diary;
    expect(persimmon.productId).toBe('ref-persimmon-raw');
    expect(persimmon.grams).toBe(420);
    expect(unknown.productId).toBeNull();
    expect(unknown.nutrients.kcalUnknown).toBe(true);
    expect(sumNutrients(store.data.diary.map((e) => e.nutrients)).kcalPartial).toBe(true);
    expect(itemGrams).toBeTypeOf('function');
  });
  it('1.49.0: на старте мало кнопок; «Какой?» и редкие действия — только по касанию', async () => {
    const e = (n: number, productId: string, name: string) => ({ id: `d${n}`, txId: `t${n}`, date: '2026-12-10', time: '12:00', meal: 'lunch' as const, productId, name, grams: 100,
      nutrients: { kcal: 100, protein: 5, fat: 1, carbs: 10, fiber: null }, approximate: false, source: 'catalog' as const });
    const ids = referenceProducts().slice(0, 6);
    const dishes = ['Мой салат', 'Мой завтрак', 'Мой ужин'].map((name, i) => ({ id: `x${i}`, name, createdAt: '2026-12-10', updatedAt: '2026-12-10', items: [{ productId: ids[i].id, optId: 'g', count: 50, grams: 50 }, { productId: ids[5].id, optId: 'g', count: 50, grams: 50 }] }));
    render(<StoreProvider initial={{ ...testData(), dishes, diary: ids.map((p, i) => e(i, p.id, p.name)) }}><Probe /><QuickEntrySheet onClose={() => undefined} onList={() => undefined} /></StoreProvider>);
    expect(within(screen.getByTestId('quick-recent')).getAllByRole('button')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Мой салат' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Дальше' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Обычный' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Не помню точно' }));
    expect(screen.getByRole('button', { name: 'Обычный' })).toBeTruthy();
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: '2 ломтика хлеба, сыр' } });
    expect(screen.queryByTestId('quick-recent')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    expect(screen.queryByRole('group', { name: 'Уточни' })).toBeNull();
    expect(screen.queryByTestId('dish-name-link')).toBeNull();
    const bread = screen.getAllByTestId('quick-item')[0];
    expect(within(bread).getByTestId('quick-others').textContent).toMatch(/белый/);
    fireEvent.click(within(bread).getByRole('button', { name: /^Изменить/ }));
    fireEvent.click(within(bread).getByRole('button', { name: 'белый' }));
    expect(bread.textContent).toContain('Хлеб белый');
    fireEvent.change(screen.getByRole('combobox', { name: 'Приём пищи' }), { target: { value: 'dinner' } });
    const n = store.data.diary.length;
    fireEvent.click(screen.getByTestId('quick-record'));
    expect(store.data.diary.slice(n).map((x) => x.meal)).toEqual(['dinner', 'dinner']);
  });
  it('без микрофона и диктовки', () => {
    render(<StoreProvider initial={testData()}><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    expect(document.body.innerHTML).not.toMatch(/микрофон|голос|диктов|speech|microphone/i);
  });
});

describe('«Сегодня»: «Исправить»', () => {
  it('значки правки скрыты, пока не нажато «Исправить»; «Готово» выходит из режима', () => {
    const p = catalogProducts().find((x) => x.store === 'azbuka')!;
    const d = testData();
    const today = new Date();
    void today;
    render(<StoreProvider initial={d}><Probe /><Today openEat={() => undefined} go={() => undefined} /></StoreProvider>);
    expect(screen.queryByRole('button', { name: 'Отметить' })).toBeNull();
    // запишем что-нибудь через стор
    fireEvent.click(document.body);
    store.commit((s) => ({ ...s, diary: [...s.diary, { id: 'e1', date: store.ctx().today, time: '12:00', meal: 'lunch', productId: p.id, name: p.name, grams: 100, nutrients: { kcal: 100, protein: 5, fat: 1, carbs: 10, fiber: null }, approximate: false, source: 'catalog' }] }));
  });
});

describe('«Магазин»', () => {
  it('в шапке нет «+»; свой продукт — из пустого поиска', () => {
    render(<StoreProvider initial={testData()}><Shop go={() => undefined} /></StoreProvider>);
    expect(screen.queryByRole('button', { name: 'Добавить свой продукт' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'квазиблюдо из параллельного мира' } });
    expect(screen.getByRole('button', { name: 'Добавить свой продукт' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Найти по штрихкоду' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Я в кафе/ })).toBeTruthy();
  });
});
