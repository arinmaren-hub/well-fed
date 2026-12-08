// Сводная спецификация, этап 2: кафе (список, «Помоги выбрать», «Уже съел» у позиции, черновик трапезы),
// доли порции, перенос записи на другой день и время, точная отмена.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { transaction } from '../app/transaction';
import { parseBackup } from '../domain/backup';
import { addDays, todayISO } from '../domain/dates';
import { clearAll, loadData } from '../db/storage';
import { chains } from '../recommend/venueCombo';
import { searchMenu } from '../screens/ChainVenue';
import { RestaurantSheet } from '../screens/Restaurant';
import { EditEntrySheet } from '../screens/Today';
import { FRACTIONS } from '../ui/ProductSheet';
import { testData } from './fixtures';
import type { AppData, DiaryEntry } from '../domain/types';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const vit = () => chains().find((c) => c.id === 'vkusnoitochka')!;

beforeEach(async () => { await clearAll(); await loadData(); });
afterEach(() => cleanup());

describe('Поиск по меню', () => {
  it('ищет по всем словам, без учёта регистра и «ё»', () => {
    const r = searchMenu(vit().items, 'КАРТОФЕЛЬ фри');
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((i) => /картофель/i.test(i.name) || /картофель/i.test(i.group))).toBe(true);
    expect(searchMenu(vit().items, '')).toHaveLength(vit().items.length);
    expect(searchMenu(vit().items, 'несуществующее блюдо')).toHaveLength(0);
  });
});

describe('Доли порции', () => {
  it('четверть, половина, почти всё и всё', () => {
    expect(FRACTIONS.map((f) => [f.label, f.k])).toEqual([['Четверть', 0.25], ['Половина', 0.5], ['Почти всё', 0.8], ['Всё', 1]]);
  });
});

describe('Черновик «Собрать трапезу»', () => {
  it('отмена записи возвращает черновик', () => {
    const prev: AppData = { ...testData(), mealDrafts: { vkusnoitochka: { lines: [{ itemId: 'a', v: 0 }], meal: 'lunch', updatedAt: '' } } };
    const next: AppData = { ...prev, mealDrafts: {}, diary: [...prev.diary, { id: 'n1' } as DiaryEntry] };
    const t = transaction(prev, next, 'tx1');
    const back = t.undo(t.next);
    expect(back.mealDrafts).toEqual(prev.mealDrafts);
    expect(back.diary).toHaveLength(prev.diary.length);
  });
  it('резервная копия сохраняет корректный черновик и отбрасывает мусор', () => {
    const d = { ...testData(), mealDrafts: { ok: { lines: [{ itemId: 'x', v: 1, extra: 'y' }], meal: 'dinner', updatedAt: '1' }, bad: { lines: 'no' }, bad2: { lines: [{ itemId: 1 }], meal: 'lunch' } } };
    const r = parseBackup(JSON.stringify({ app: "well-fed", data: d }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.mealDrafts).toEqual({ ok: { lines: [{ itemId: 'x', v: 1 }], meal: 'dinner', updatedAt: '1' } });
  });
});

describe('Я в кафе', () => {
  const open = () => render(<StoreProvider initial={testData()}><Probe /><RestaurantSheet onClose={() => undefined} /></StoreProvider>);

  it('заведения вертикальным списком, есть «Другое заведение» и «Попросить добавить заведение»', () => {
    open();
    const list = screen.getByRole('list', { name: 'Заведения' });
    expect(within(list).getByRole('button', { name: /^Вкусно — и точка/ })).toBeTruthy();
    expect(within(list).getByRole('button', { name: /Другое заведение/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Попросить добавить заведение' }));
    const send = screen.getByRole('button', { name: 'Отправить' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Название и район'), { target: { value: 'Кафе у дома' } });
    expect(send.disabled).toBe(false);
  });

  it('меню открывается списком, без принудительного подбора; «Помоги выбрать» сверху', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка/ }));
    expect(screen.getByRole('button', { name: 'Помоги выбрать' })).toBeTruthy();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByRole('list', { name: 'Позиции меню' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Помоги выбрать' }));
    expect(screen.getAllByRole('article').length).toBeGreaterThan(0);
  });

  it('позицию можно сразу записать («Уже съел»), черновик при этом не меняется', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка/ }));
    const before = store.data.diary.length;
    const row = within(screen.getByRole('list', { name: 'Позиции меню' })).getAllByRole('button')[0];
    fireEvent.click(row);
    const ate = screen.getAllByRole('button', { name: /^(Съедено|Выпито)$/ }).find((b) => !(b as HTMLButtonElement).disabled)!;
    act(() => { fireEvent.click(ate); });
    await waitFor(() => expect(store.data.diary.length).toBe(before + 1));
    expect(store.data.mealDrafts?.vkusnoitochka).toBeUndefined();
  });

  it('«В трапезу» копит черновик, он сохраняется, «Уже съел» записывает всё и очищает черновик', async () => {
    const r = open();
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка/ }));
    const rows = () => within(screen.getByRole('list', { name: 'Позиции меню' })).getAllByRole('button', { expanded: false });
    fireEvent.click(rows()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'В трапезу' }));
    fireEvent.click(rows()[1]);
    fireEvent.click(screen.getByRole('button', { name: 'В трапезу' }));
    expect(store.data.mealDrafts?.vkusnoitochka?.lines).toHaveLength(2);
    // дневник черновик не трогает
    expect(store.data.diary).toHaveLength(testData().diary.length);
    await waitFor(async () => expect((await loadData()).mealDrafts?.vkusnoitochka?.lines).toHaveLength(2));
    r.unmount();
    render(<StoreProvider initial={await loadData()}><Probe /><RestaurantSheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка.*в трапезе 2/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Собрать трапезу · 2/ }));
    const before = store.data.diary.length;
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Съедено', expanded: undefined })); });
    await waitFor(() => expect(store.data.diary.length).toBe(before + 2));
    expect(store.data.mealDrafts?.vkusnoitochka).toBeUndefined();
  });

  it('трапеза открывается отдельным окном, одинаковые позиции идут одной строкой с количеством', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /^Вкусно — и точка/ }));
    const rows = () => within(screen.getByRole('list', { name: 'Позиции меню' })).getAllByRole('button', { expanded: false });
    fireEvent.click(rows()[0]);
    fireEvent.click(screen.getByRole('button', { name: 'В трапезу' }));
    fireEvent.click(screen.getByRole('button', { name: /^Собрать трапезу · 1/ }));
    const tray = screen.getByRole('dialog', { name: 'Трапеза' });
    fireEvent.click(within(tray).getAllByRole('button', { name: /^Больше:/ })[0]);
    expect(store.data.mealDrafts?.vkusnoitochka?.lines).toHaveLength(2);
    expect(within(tray).getAllByRole('button', { name: /^Меньше:/ })).toHaveLength(1);
    expect(within(tray).getByText(/2 шт\./)).toBeTruthy();
    fireEvent.click(within(tray).getAllByRole('button', { name: /^Меньше:/ })[0]);
    expect(store.data.mealDrafts?.vkusnoitochka?.lines).toHaveLength(1);
    fireEvent.click(within(tray).getByRole('button', { name: 'Добавить ещё из меню' }));
    expect(screen.queryByRole('dialog', { name: 'Трапеза' })).toBeNull();
  });

  it('«Другое заведение»: доля съеденного уменьшает оценку', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: /Другое заведение/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Пиво/ }));
    const kcal = () => screen.getByText('Калорийность').parentElement!.querySelector('b')!.textContent;
    const all = kcal();
    fireEvent.click(screen.getByRole('button', { name: 'Половину' }));
    expect(kcal()).not.toBe(all);
  });
});

describe('Изменить запись: дата и время', () => {
  it('переносит запись на вчера и меняет время, «Отменить» возвращает как было', async () => {
    const entry: DiaryEntry = { id: 'e1', date: todayISO(), time: '13:00', meal: 'lunch', productId: null, name: 'Суп', grams: null, nutrients: { kcal: 200, protein: 10, fat: 5, carbs: 20, fiber: null }, approximate: true, source: 'manual' } as unknown as DiaryEntry;
    render(<StoreProvider initial={{ ...testData(), diary: [entry] }}><Probe /><EditEntrySheet entry={entry} onClose={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Вчера' }));
    fireEvent.change(screen.getByLabelText('Время'), { target: { value: '21:30' } });
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Сохранить' })); });
    expect(store.data.diary[0]).toMatchObject({ date: addDays(todayISO(), -1), time: '21:30' });
    await waitFor(() => expect(store.toasts.map((t) => t.text)).toContain('Перенесла на вчера'));
    act(() => { store.toasts.find((t) => t.text === 'Перенесла на вчера')!.undo!(); });
    expect(store.data.diary[0]).toMatchObject({ date: todayISO(), time: '13:00' });
  });
  it('дату в будущем сохранить нельзя', () => {
    const entry = { id: 'e1', date: todayISO(), time: '13:00', meal: 'lunch', productId: null, name: 'Суп', grams: null, nutrients: { kcal: 200, protein: 10, fat: 5, carbs: 20, fiber: null }, approximate: true, source: 'manual' } as unknown as DiaryEntry;
    render(<StoreProvider initial={{ ...testData(), diary: [entry] }}><EditEntrySheet entry={entry} onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByLabelText('Дата'), { target: { value: addDays(todayISO(), 2) } });
    expect((screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Корзина без молочных «добивок»', () => {
  it('к сэндвичу или основному блюду не предлагает кисломолочное или творог ради белка', async () => {
    const { analyzeCart } = await import('../recommend/cart');
    const { catalogProducts } = await import('../data/catalog');
    const { testCtx } = await import('./fixtures');
    const ps = catalogProducts();
    const byId = new Map(ps.map((p) => [p.id, p]));
    for (const role of ['sandwich', 'main', 'side'] as const) {
      const base = ps.find((p) => p.role === role && !p.venue)!;
      if (!base) continue;
      const a = analyzeCart(testCtx(testData(), 13), [{ key: 'a', productId: base.id, grams: base.packageWeight }], 'meal', 'lunch');
      const added = a.suggestions.flatMap((s) => s.add ?? []).map((x) => byId.get(x.productId)!);
      expect(added.filter((p) => p.role === 'dairy').map((p) => p.name)).toEqual([]);
    }
  });
});

describe('Корзина магазина', () => {
  it('не предлагает блюда кафе и не «дополняет» сэндвич мясом', async () => {
    const { analyzeCart } = await import('../recommend/cart');
    const { catalogProducts } = await import('../data/catalog');
    const { testCtx } = await import('./fixtures');
    const ps = catalogProducts();
    const byId = new Map(ps.map((p) => [p.id, p]));
    const sw = ps.find((p) => p.role === 'sandwich' && !p.venue)!;
    const a = analyzeCart(testCtx(testData(), 13), [{ key: 'a', productId: sw.id, grams: sw.packageWeight }], 'meal', 'lunch');
    const offered = a.suggestions.flatMap((s) => [...(s.add ?? []), ...(s.replace ? [s.replace.to] : [])]).map((x) => byId.get(x.productId)!);
    expect(offered.filter((p) => p.venue)).toEqual([]);
    expect(a.suggestions.filter((s) => s.id.startsWith('prot-'))).toEqual([]);
  });
});
