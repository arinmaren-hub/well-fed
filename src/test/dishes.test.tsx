// 1.29.0: твои блюда (сценарии J, K, L спецификации) — сохранение, узнавание по названию, временная правка, явное обновление.
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { catalogProducts } from '../data/catalog';
import { referenceProducts } from '../data/reference';
import { migrate } from '../domain/data';
import { deleteDish, findDish, renameDish, repeatedCombo, saveDish, shouldOfferName } from '../domain/dishes';
import { itemGrams, resolveText, type ResolveCtx } from '../domain/quickResolve';
import { QuickEntrySheet, record } from '../ui/QuickEntry';
import { MemorySettings } from '../ui/Memory';
import { testData } from './fixtures';
import type { AppData, Product } from '../domain/types';

afterEach(() => { cleanup(); sessionStorage.clear(); });
let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const all = [...catalogProducts(), ...referenceProducts()];
const find = (id: string): Product | undefined => all.find((p) => p.id === id);
const ctx = (d: AppData): ResolveCtx => ({ products: catalogProducts(), reference: referenceProducts(), data: d });
// Бутерброд из шести ингредиентов (сценарий J)
const SANDWICH = 'Два ломтика бородинского, сливочное масло, два ломтика сыра, помидор, огурец, лист салата';

function sandwichDay(d: AppData, date: string) {
  const r = resolveText(SANDWICH, ctx(d));
  return { r, d: record(d, r, r, 'breakfast', find, date) };
}

describe('Сочетание из шести ингредиентов (J)', () => {
  it('все шесть находятся и записываются одной записью', () => {
    const { r, d } = sandwichDay(testData(), '2026-12-09');
    expect(r.filter((i) => i.product)).toHaveLength(6);
    expect(d.diary.filter((e) => e.date === '2026-12-09')).toHaveLength(6);
  });
});

describe('Предложение дать название (K)', () => {
  it('в первый раз не предлагает; во второй, в другой день — предлагает', () => {
    const first = sandwichDay(testData(), '2026-12-09');
    expect(shouldOfferName(testData(), first.r, '2026-12-09')).toBe(false);
    const again = resolveText(SANDWICH, ctx(first.d));
    expect(shouldOfferName(first.d, again, '2026-12-10')).toBe(true);
  });
  it('тот же день не считается повтором (это одна и та же еда, а не привычка)', () => {
    const first = sandwichDay(testData(), '2026-12-09');
    expect(repeatedCombo(first.d.diary, first.r.map((i) => i.product!.id), '2026-12-09')).toBe(false);
  });
  it('после «Не надо» не предлагает снова для этого сочетания', () => {
    const first = sandwichDay(testData(), '2026-12-09');
    const again = resolveText(SANDWICH, ctx(first.d));
    const after = record(first.d, again, again, 'breakfast', find, '2026-12-10', { decline: true });
    const third = resolveText(SANDWICH, ctx(after));
    expect(shouldOfferName(after, third, '2026-12-11')).toBe(false);
  });
  it('с названием «Мой бутерброд» дальше достаточно написать только его', () => {
    const first = sandwichDay(testData(), '2026-12-09');
    const again = resolveText(SANDWICH, ctx(first.d));
    const named = record(first.d, again, again, 'breakfast', find, '2026-12-10', { name: 'Мой бутерброд' });
    expect(named.dishes).toHaveLength(1);
    const r = resolveText('мой бутерброд', ctx(named));
    expect(r).toHaveLength(6);
    expect(r.map((i) => i.product?.id)).toEqual(again.map((i) => i.product?.id));
    expect(r.map(itemGrams)).toEqual(again.map(itemGrams));
    expect(r.every((i) => i.dish === named.dishes![0].id)).toBe(true);
  });
  it('блюдо узнаётся в длинной фразе и с числом: «два моих бутерброда, хурма»', () => {
    const d = saveDish(testData(), 'Мой бутерброд', [{ productId: 'ref-persimmon-raw', optId: 'piece', count: 1, grams: 168 }, { productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]);
    const r = resolveText('два моих бутерброда, хурма', ctx(d));
    expect(r).toHaveLength(3);
    expect(r[0].count).toBe(2);
    expect(r[2].product?.id).toBe('ref-persimmon-raw');
    expect(r[2].dish).toBeUndefined();
  });
});

describe('«Мой бутерброд без масла» (L)', () => {
  const named = () => {
    const first = sandwichDay(testData(), '2026-12-09');
    const again = resolveText(SANDWICH, ctx(first.d));
    return record(first.d, again, again, 'breakfast', find, '2026-12-10', { name: 'Мой бутерброд' });
  };
  it('масло убирается только из этой записи; сохранённое блюдо не меняется', () => {
    const d = named();
    const r = resolveText('Мой бутерброд без масла', ctx(d));
    expect(r).toHaveLength(5);
    expect(r.some((i) => /масл/i.test(i.product?.name ?? ''))).toBe(false);
    const after = record(d, r, r, 'lunch', find, '2026-12-11');
    expect(after.dishes![0].items).toHaveLength(6);
    expect(resolveText('мой бутерброд', ctx(after))).toHaveLength(6);
  });
  it('обновить блюдо — только явно; прошлые записи дневника не меняются', () => {
    const d = named();
    const before = d.diary.map((e) => ({ ...e }));
    const r = resolveText('Мой бутерброд без масла', ctx(d));
    const after = record(d, r, r, 'lunch', find, '2026-12-11', { updateDish: d.dishes![0].id });
    expect(after.dishes![0].items).toHaveLength(5);
    expect(after.diary.slice(0, before.length)).toEqual(before);
  });
  it('строки из блюда не переписывают привычные порции продуктов', () => {
    const d = named();
    const prefs = d.portionPrefs;
    const r = resolveText('мой бутерброд', ctx(d)).map((i, n) => (n === 0 ? { ...i, count: 3 } : i));
    expect(record(d, r, r, 'lunch', find, '2026-12-11').portionPrefs).toEqual(prefs);
  });
});

describe('Управление и сохранность', () => {
  it('переименовать и удалить; после переименования узнаётся новое название', () => {
    let d = saveDish(testData(), 'Мой бутерброд', [{ productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]);
    const id = d.dishes![0].id;
    d = renameDish(d, id, 'Утренний бутерброд');
    expect(findDish('утренний бутерброд', d.dishes)?.id).toBe(id);
    expect(findDish('бутерброд', d.dishes)).toBeUndefined();
    expect(deleteDish(d, id).dishes).toEqual([]);
  });
  it('пропавший продукт блюда — строка «не нашлось», а не молча меньше еды', () => {
    const d = saveDish(testData(), 'Мой завтрак', [{ productId: 'gone-1', optId: 'g', count: 50, grams: 50 }, { productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]);
    const r = resolveText('мой завтрак', ctx(d));
    expect(r).toHaveLength(2);
    expect(r[0].product).toBeNull();
  });
  it('migrate: битые блюда отбрасываются, лишние поля и целые блюда сохраняются', () => {
    const m = migrate({ ...testData(), dishes: [null, { id: 'x' }, { id: 'd1', name: 'Мой', items: [{ productId: 'a', optId: 'g', count: 5, grams: 5 }, { bad: 1 }], color: 'green' }], dishPromptOff: ['a+b', 3] });
    expect(m.dishes).toEqual([{ id: 'd1', name: 'Мой', items: [{ productId: 'a', optId: 'g', count: 5, grams: 5 }], color: 'green' }]);
    expect(m.dishPromptOff).toEqual(['a+b']);
  });
});

describe('Интерфейс', () => {
  it('«Дать название» в проверке → запись сохраняет блюдо; в «Памяти» его можно переименовать и удалить', async () => {
    render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'хурма и ложка мёда' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByTestId('dish-more'));
    fireEvent.click(screen.getByTestId('dish-name-link'));
    fireEvent.change(screen.getByLabelText('Название блюда'), { target: { value: 'Мой перекус' } });
    fireEvent.click(screen.getByTestId('quick-record'));
    expect(store.data.dishes?.map((x) => x.name)).toEqual(['Мой перекус']);
    expect(store.data.diary).toHaveLength(2);
    const kept = store.data;
    cleanup();
    render(<StoreProvider initial={kept}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Мой перекус' }));
    expect(screen.getAllByTestId('quick-item')).toHaveLength(2);
    expect(screen.getByTestId('dish-note').textContent).toMatch(/только эту запись/);
    cleanup();
    render(<StoreProvider initial={kept}><Probe /><MemorySettings /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Название' }));
    fireEvent.change(screen.getByLabelText('Новое название'), { target: { value: 'Полдник' } });
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(store.data.dishes?.[0].name).toBe('Полдник');
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
    expect(store.data.dishes).toEqual([]);
    expect(store.data.diary).toHaveLength(2);
    await act(() => Promise.resolve());
  });
  it('«Отменить» после записи убирает и записи, и то, что запись запомнила (название блюда, слова, порции)', async () => {
    render(<StoreProvider initial={testData()}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'хурма и ложка мёда' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByTestId('dish-more'));
    fireEvent.click(screen.getByTestId('dish-name-link'));
    fireEvent.change(screen.getByLabelText('Название блюда'), { target: { value: 'Мой перекус' } });
    fireEvent.click(screen.getByTestId('quick-record'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.dishes).toHaveLength(1);
    expect(Object.keys(store.data.quickMap ?? {}).length).toBeGreaterThan(0);
    act(() => store.toasts.find((t) => t.text.startsWith('Записала'))!.undo!());
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(store.data.diary).toHaveLength(0);
    expect(store.data.dishes ?? []).toHaveLength(0);
    expect(store.data.quickMap ?? {}).toEqual({});
    expect(store.data.portionPrefs ?? {}).toEqual({});
  });
  it('правка блюда в проверке: галочка «Сохранить изменения» появляется только при изменении', () => {
    const d = saveDish(testData(), 'Мой перекус', [{ productId: 'ref-persimmon-raw', optId: 'piece', count: 1, grams: 168 }, { productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }]);
    render(<StoreProvider initial={d}><Probe /><QuickEntrySheet onClose={() => undefined} /></StoreProvider>);
    fireEvent.change(screen.getByTestId('quick-text'), { target: { value: 'мой перекус и банан' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByTestId('dish-keep'));
    fireEvent.click(screen.getByTestId('quick-record'));
    expect(store.data.dishes?.[0].items).toHaveLength(3);
  });
});

describe('Резервная копия с повреждёнными блюдами и черновиком', () => {
  it('битые блюда и черновик в файле копии не ломают восстановление и не превращаются в мусор', async () => {
    const { makeBackup, parseBackup } = await import('../domain/backup');
    const b = makeBackup(saveDish(testData(), 'Мой перекус', [{ productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }])) as unknown as { data: Record<string, unknown> };
    b.data.dishes = [...(b.data.dishes as unknown[]), { id: 7 }, 'x', { id: 'd2', name: '', items: [] }];
    b.data.quickDraft = { text: 5 };
    b.data.dishPromptOff = 'a+b';
    const r = parseBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.dishes?.map((x) => x.name)).toEqual(['Мой перекус']);
    expect(r.data.quickDraft).toBeUndefined();
    expect(r.data.dishPromptOff).toEqual([]);
  });
  it('обрезанный файл копии не принимается', async () => {
    const { makeBackup, parseBackup } = await import('../domain/backup');
    const text = JSON.stringify(makeBackup(saveDish(testData(), 'Мой перекус', [{ productId: 'ref-honey', optId: 'tsp', count: 1, grams: 7 }])));
    expect(parseBackup(text.slice(0, Math.floor(text.length / 2))).ok).toBe(false);
  });
});
