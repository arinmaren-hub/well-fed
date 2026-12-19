// 1.48.3: яйца и другое штучное из общего справочника — в штуках при правке записи и в дневнике.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { todayISO } from '../domain/dates';
import { clearAll, loadData } from '../db/storage';
import { diaryEntryFor } from '../domain/fridge';
import { eatPieceOf, entryAmountLabel } from '../domain/nutrition';
import { referenceProducts } from '../data/reference';
import { EditEntrySheet } from '../screens/Today';
import { testData } from './fixtures';

let store!: ReturnType<typeof useStore>;
function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
const egg = () => referenceProducts().find((p) => p.id === 'ref-egg-boiled')!;

beforeEach(async () => { await clearAll(); await loadData(); });
afterEach(() => cleanup());

describe('Яйца в штуках', () => {
  it('у варёного яйца есть штука ≈ 50 г', () => {
    expect(eatPieceOf(egg())).toMatchObject({ grams: 50, forms: ['яйцо', 'яйца', 'яиц'] });
  });
  it('в дневнике: «2 яйца · 100 г», а взвешенное — просто граммами', () => {
    expect(entryAmountLabel({ name: 'Яйцо', grams: 100 }, egg())).toBe('2 яйца · 100 г');
    expect(entryAmountLabel({ name: 'Яйцо', grams: 50 }, egg())).toBe('1 яйцо · 50 г');
    expect(entryAmountLabel({ name: 'Яйцо', grams: 75 }, egg())).toBe('1,5 шт. · 75 г');
    expect(entryAmountLabel({ name: 'Яйцо', grams: 140 }, egg())).toBe('140 г');
    expect(entryAmountLabel({ name: 'Суп', grams: 300 }, null)).toBe('300 г');
  });
  it('правка записи: «2 яйца», плюс — 3 яйца = 150 г и КБЖУ пересчитаны', () => {
    const entry = { ...diaryEntryFor(egg(), 100, todayISO(), 'breakfast'), id: 'e1', time: '09:00' };
    render(<StoreProvider initial={{ ...testData(), diary: [entry] }}><Probe /><EditEntrySheet entry={entry} onClose={() => undefined} /></StoreProvider>);
    expect(screen.getByText('2 яйца')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Больше' }));
    expect(screen.getByText('3 яйца')).toBeTruthy();
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Сохранить' })); });
    expect(store.data.diary[0].grams).toBe(150);
    expect(Math.round(store.data.diary[0].nutrients.kcal)).toBe(Math.round(entry.nutrients.kcal * 1.5));
  });
  it('старая запись с весом не по штукам открывается в граммах и не округляется', () => {
    const entry = { ...diaryEntryFor(egg(), 140, todayISO(), 'breakfast'), id: 'e2', time: '09:00' };
    render(<StoreProvider initial={{ ...testData(), diary: [entry] }}><Probe /><EditEntrySheet entry={entry} onClose={() => undefined} /></StoreProvider>);
    expect((screen.getByLabelText('Сколько, г') as HTMLInputElement).value).toBe('140');
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Сохранить' })); });
    expect(store.data.diary[0].grams).toBe(140);
  });
});
