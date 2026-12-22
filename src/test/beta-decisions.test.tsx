// 1.48.4: три решения перед бетой (обзор UX и надёжности): аллергия без «Азбуки», фразы без имени, вопрос о магазине в первой настройке.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { StoreProvider, useStore } from '../app/store';
import { Onboarding } from '../screens/Onboarding';
import { generateVariants, productIndex } from '../recommend/engine';
import { allergyVerdict } from '../domain/allergens';
import { ARINA } from '../domain/personal';
import { emptyData } from '../domain/data';
import { testCtx, testData } from './fixtures';

afterEach(() => cleanup());

describe('Аллергия и «не покупаю в «Азбуке»»', () => {
  for (const allergies of [['орехи'], ['молоко'], ['глютен', 'яйцо']]) {
    it(`${allergies.join(', ')}, дома пусто: подбор не пустой, только продукты с известным составом без аллергена`, () => {
      const d = testData();
      const ctx = { ...testCtx({ ...d, profile: { ...d.profile!, allergies } }, 13), shopStores: [] as string[] };
      const idx = productIndex(ctx.products);
      const r = generateVariants(ctx, { situation: 'lunch', meal: 'lunch' });
      expect(r.variants.length).toBeGreaterThan(0);
      for (const v of r.variants) for (const i of v.items) {
        const p = idx.get(i.productId) ?? ctx.products.find((x) => x.id === i.productId);
        expect(p, i.productId).toBeTruthy();
        expect(p!.store).not.toBe('azbuka');
        expect(allergyVerdict(p!, allergies).verdict).toBe('none');
      }
    });
  }
  it('с «Азбукой» и без аллергии подбор как раньше (запасной путь не включается)', () => {
    const ctx = { ...testCtx(testData(), 13), shopStores: ['azbuka'] };
    const r = generateVariants(ctx, { situation: 'lunch', meal: 'lunch' });
    expect(r.variants.some((v) => v.items.some((i) => i.productId.startsWith('av-')))).toBe(true);
  });
});

describe('Фразы-пасхалки', () => {
  // 2026-12-22 Арина: пасхалка — именно от неё, с её именем (решение «без имени» из 1.48.5 отменено).
  it('пять фраз Арины с её именем', () => {
    for (const t of ARINA) expect(t).toMatch(/Арин/);
    expect(ARINA).toHaveLength(5);
  });
});

describe('Первая настройка: где покупаешь', () => {
  let store!: ReturnType<typeof useStore>;
  function Probe() { const s = useStore(); useEffect(() => { store = s; }); return null; }
  const run = async (choice: string) => {
    render(<StoreProvider initial={emptyData()}><Probe /><Onboarding /></StoreProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.change(screen.getByLabelText('Возраст'), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Рост, см'), { target: { value: '178' } });
    fireEvent.change(screen.getByLabelText('Текущий вес, кг'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('К чему идём, кг'), { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByRole('button', { name: choice }));
    fireEvent.click(screen.getByRole('button', { name: 'Дальше' }));
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    await waitFor(() => expect(store.data.settings.onboarded).toBe(true));
  };
  it('«В других магазинах» → магазины каталога не выбраны', async () => {
    await run('В других магазинах');
    expect(store.data.settings.shopStores).toEqual([]);
  });
  it('«Бываю в «Азбуке вкуса»» → «Азбука» выбрана', async () => {
    await run('Бываю в «Азбуке вкуса»');
    expect(store.data.settings.shopStores).toEqual(['azbuka']);
  });
});

describe('Пояснения без выдуманных упаковок', () => {
  it('у еды из справочника «в своём магазине» нет «упаковки как раз на один раз» и «части упаковки»', () => {
    const d = testData();
    const ctx = { ...testCtx({ ...d, profile: { ...d.profile!, allergies: ['орехи'] } }, 9), shopStores: [] as string[] };
    for (const meal of ['breakfast', 'lunch', 'dinner'] as const) {
      const r = generateVariants(ctx, { situation: meal, meal });
      for (const v of r.variants) expect(v.reasons.join(' ')).not.toMatch(/упаковк/i);
    }
  });
});
