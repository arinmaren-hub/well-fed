// Подсказки при первом использовании, тёплые фразы и пасхалка от Арины.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { StoreProvider } from '../app/store';
import { migrate } from '../domain/data';
import { ARINA, ARINA_COOLDOWN_MS, arinaNote, arinaPending, arinaScheduled, ARINA_DAYS, thankArina, hintDone, isSweet, markHint, markPhrase, phraseReady } from '../domain/personal';
import { catalogProducts } from '../data/catalog';
import { pieceOf } from '../domain/nutrition';
import { ProductSheet } from '../ui/ProductSheet';
import { App } from '../App';
import { useStore } from '../app/store';
import { testData } from './fixtures';

afterEach(() => cleanup());
const NOW = new Date('2026-03-10T14:00:00');
const always = () => 0; // шанс выпал

describe('Пасхалка от Арины', () => {
  it('раз в 8 дней, считая от «Спасибо»', () => {
    expect(ARINA_COOLDOWN_MS).toBe(8 * 86400e3);
    const r1 = arinaNote(testData(), NOW, always)!;
    expect(r1).toBeTruthy();
    const thanked = new Date(NOW.getTime() + 3 * 86400e3);
    const d = thankArina(r1.next, thanked);
    expect(arinaNote(d, new Date(thanked.getTime() + ARINA_COOLDOWN_MS - 60_000), always)).toBeNull();
    expect(arinaNote(d, new Date(thanked.getTime() + ARINA_COOLDOWN_MS + 60_000), always)).toBeTruthy();
  });
  it('после перерыва показывается на первом же сладком', () => {
    expect(arinaNote(testData(), NOW, () => 0.99)).toBeTruthy();
  });
  it('висит, пока не нажато «Спасибо»: новая не появляется, старая не исчезает', () => {
    const r = arinaNote(testData(), NOW, always)!;
    expect(arinaPending(r.next)).toBe(r.text);
    const later = new Date(NOW.getTime() + 30 * 86400e3);
    expect(arinaNote(r.next, later, always)).toBeNull();
    expect(arinaPending(r.next)).toBe(r.text);
    expect(arinaPending(thankArina(r.next, later))).toBeNull();
  });
  it('две одинаковые фразы подряд не повторяются', () => {
    let d = testData();
    let t = NOW.getTime();
    let prev: string | null = null;
    for (let i = 0; i < 30; i++) {
      const r = arinaNote(d, new Date(t), () => (i % 7) / 7)!;
      expect(r.text).not.toBe(prev);
      expect(ARINA).toContain(r.text);
      prev = r.text; d = thankArina(r.next, new Date(t)); t += ARINA_COOLDOWN_MS + 1;
    }
  });
  it('отметка переживает перезагрузку и миграцию данных', () => {
    const r = arinaNote(testData(), NOW, always)!;
    const restored = migrate(JSON.parse(JSON.stringify(r.next)));
    expect(arinaPending(restored)).toBe(r.text);
    const thanked = migrate(JSON.parse(JSON.stringify(thankArina(restored, NOW))));
    expect(arinaPending(thanked)).toBeNull();
    expect(arinaNote(thanked, new Date(NOW.getTime() + 86400e3), always)).toBeNull();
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

describe('Разовая пасхалка в назначенный день', () => {
  const DAY = ARINA_DAYS[ARINA_DAYS.length - 1];
  const before = new Date(Date.parse(DAY) - 86400e3).toISOString().slice(0, 10);
  const after = new Date(Date.parse(DAY) + 2 * 86400e3).toISOString().slice(0, 10);
  it('появляется в этот день даже во время перерыва и без сладкого, ровно один раз', () => {
    const shown = thankArina(arinaNote(testData(), NOW, always)!.next, new Date(Date.parse(DAY) - 86400e3));
    expect(arinaScheduled(shown, before)).toBeNull();
    const d = arinaScheduled(shown, DAY, new Date(DAY + 'T10:00:00'), always)!;
    expect(arinaPending(d)).toBeTruthy();
    expect(ARINA[d.personal!.arina!.last!]).not.toBe(ARINA[shown.personal!.arina!.last!]);
    const thanked = thankArina(d, new Date(DAY + 'T11:00:00'));
    expect(arinaScheduled(thanked, DAY)).toBeNull();
    expect(arinaScheduled(migrate(JSON.parse(JSON.stringify(thanked))), after)).toBeNull();
    // следующие 8 дней считаются от этого «Спасибо»
    expect(arinaNote(thanked, new Date(Date.parse(DAY + 'T11:00:00') + ARINA_COOLDOWN_MS - 60_000), always)).toBeNull();
  });
  it('если не открывал в тот день — покажется при следующем открытии', () => {
    expect(arinaPending(arinaScheduled(testData(), after, NOW, always)!)).toBeTruthy();
  });
  it('если фраза уже висит, вторая не добавляется', () => {
    const r = arinaNote(testData(), NOW, always)!;
    const d = arinaScheduled(r.next, DAY)!;
    expect(arinaPending(d)).toBe(r.text);
    expect(arinaScheduled(thankArina(d), DAY)).toBeNull();
  });
});

describe('Пасхалка на экране', () => {
  it('видна с кнопкой «Спасибо» и пропадает только после нажатия', () => {
    const base = testData();
    const r = arinaNote({ ...base, settings: { ...base.settings, theme: 'light' } }, NOW, always)!;
    let latest = r.next;
    function Spy() { latest = useStore().data; return null; }
    render(createElement(StoreProvider, { initial: r.next, children: [createElement(App, { key: 'a' }), createElement(Spy, { key: 's' })] }));
    expect(screen.getByText(r.text)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Спасибо' }));
    expect(screen.queryByText(r.text)).toBeNull();
    expect(latest.personal?.arina?.pending).toBe(false);
    expect(latest.personal?.arina?.thanked).toBeTruthy();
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
