// Подсказки при первом использовании, тёплые фразы и пасхалка от Арины.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { StoreProvider } from '../app/store';
import { migrate } from '../domain/data';
import { ARINA, ARINA_COOLDOWN_MS, arinaNote, hintDone, isSweet, markHint, markPhrase, phraseReady } from '../domain/personal';
import { catalogProducts } from '../data/catalog';
import { pieceOf } from '../domain/nutrition';
import { ProductSheet } from '../ui/ProductSheet';
import { testData } from './fixtures';

afterEach(() => cleanup());
const NOW = new Date('2026-03-10T14:00:00');
const always = () => 0; // шанс выпал

describe('Пасхалка от Арины', () => {
  it('не чаще раза в 14 дней, даже если шанс выпадает каждый раз', () => {
    const r1 = arinaNote(testData(), NOW, always)!;
    expect(r1).toBeTruthy();
    expect(arinaNote(r1.next, new Date(NOW.getTime() + ARINA_COOLDOWN_MS - 60_000), always)).toBeNull();
    expect(arinaNote(r1.next, new Date(NOW.getTime() + ARINA_COOLDOWN_MS + 60_000), always)).toBeTruthy();
  });
  it('после перерыва — не каждый раз, а с небольшой вероятностью', () => {
    expect(arinaNote(testData(), NOW, () => 0.9)).toBeNull();
  });
  it('две одинаковые фразы подряд не повторяются', () => {
    let d = testData();
    let t = NOW.getTime();
    let prev: string | null = null;
    for (let i = 0; i < 30; i++) {
      const r = arinaNote(d, new Date(t), () => (i % 7) / 7 * 0.2)!;
      expect(r.text).not.toBe(prev);
      expect(ARINA).toContain(r.text);
      prev = r.text; d = r.next; t += ARINA_COOLDOWN_MS + 1;
    }
  });
  it('отметка переживает перезагрузку и миграцию данных', () => {
    const r = arinaNote(testData(), NOW, always)!;
    const restored = migrate(JSON.parse(JSON.stringify(r.next)));
    expect(arinaNote(restored, new Date(NOW.getTime() + 86400e3), always)).toBeNull();
    expect(migrate({ ...testData(), personal: 'мусор' }).personal).toBeUndefined();
  });
  it('срабатывает только на сладкое; обычная еда не подходит', () => {
    const sweet = catalogProducts().find((p) => p.role === 'dessert');
    const main = catalogProducts().find((p) => p.role === 'main' && !/торт|десерт/i.test(p.name));
    expect(isSweet(sweet)).toBe(true);
    expect(isSweet(main)).toBe(false);
  });
  it('фразы не говорят о весе, дефиците, «заслуженной» еде или пропусках', () => {
    for (const t of ARINA) expect(t).not.toMatch(/вес|похуд|дефицит|заслуж|заработ|пропуст|меньше|калори/i);
  });
});

describe('Тёплые фразы', () => {
  it('каждая не чаще раза в 3 дня', () => {
    const d = markPhrase(testData(), 'loved', NOW);
    expect(phraseReady(d, 'loved', new Date(NOW.getTime() + 86400e3))).toBe(false);
    expect(phraseReady(d, 'loved', new Date(NOW.getTime() + 3 * 86400e3))).toBe(true);
    expect(phraseReady(d, 'stocked', NOW)).toBe(true);
  });
});

describe('Подсказки', () => {
  it('отметка сохраняется и подсказка больше не показывается', () => {
    const d = markHint(testData(), 'swipe');
    expect(hintDone(d, 'swipe')).toBe(true);
    expect(hintDone(migrate(JSON.parse(JSON.stringify(d))), 'swipe')).toBe(true);
  });
  it('подсказка про порцию исчезает после выбора доли и после «×»', () => {
    const p = catalogProducts().find((x) => !x.venue && x.packageWeight >= 200 && x.unit !== 'ml' && !pieceOf(x))!;
    render(createElement(StoreProvider, { initial: testData(), children: createElement(ProductSheet, { p, onClose: () => undefined }) }));
    expect(document.querySelector('[data-hint="portion"]')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Половина' }));
    expect(document.querySelector('[data-hint="portion"]')).toBeNull();
    cleanup();
    render(createElement(StoreProvider, { initial: testData(), children: createElement(ProductSheet, { p, onClose: () => undefined }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Понятно, больше не показывать' }));
    expect(document.querySelector('[data-hint="portion"]')).toBeNull();
  });
});
