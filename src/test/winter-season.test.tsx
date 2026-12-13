// Зимнее оформление (вариант Арины): границы сезона по календарю устройства и смена в полночь без перезапуска.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { isWinterSeason, useWinterTheme } from '../winter/useWinterTheme';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('isWinterSeason', () => {
  it.each([
    [at(2026, 11, 30, 23, 59), false],
    [at(2026, 12, 1, 0, 0), true],
    [at(2026, 12, 31, 23, 59), true],
    [at(2027, 1, 1, 0, 0), true],
    [at(2027, 1, 15, 23, 59), true],
    [at(2027, 1, 16, 0, 0), false],
    [at(2027, 7, 15), false],
  ])('%s → %s', (d, want) => expect(isWinterSeason(d)).toBe(want));
});

function Probe() { return <span data-testid="w">{useWinterTheme() ? 'on' : 'off'}</span>; }
const fake = () => vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

describe('useWinterTheme', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('15 → 16 января: выключается в полночь без перезапуска', () => {
    fake(); vi.setSystemTime(at(2027, 1, 15, 23, 58));
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('w').textContent).toBe('on');
    act(() => { vi.advanceTimersByTime(3 * 60_000); });
    expect(getByTestId('w').textContent).toBe('off');
  });

  it('30 ноября → 1 декабря: включается в полночь', () => {
    fake(); vi.setSystemTime(at(2026, 11, 30, 23, 59));
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('w').textContent).toBe('off');
    act(() => { vi.advanceTimersByTime(2 * 60_000); });
    expect(getByTestId('w').textContent).toBe('on');
  });

  it('31 декабря → 1 января: остаётся включённым', () => {
    fake(); vi.setSystemTime(at(2026, 12, 31, 23, 59));
    const { getByTestId } = render(<Probe />);
    act(() => { vi.advanceTimersByTime(5 * 60_000); });
    expect(getByTestId('w').textContent).toBe('on');
  });

  it('после сна устройства: проверка при возвращении в приложение', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at(2027, 1, 15, 22, 0));
    const { getByTestId } = render(<Probe />);
    vi.setSystemTime(at(2027, 1, 16, 9, 0));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(getByTestId('w').textContent).toBe('off');
  });
});

describe('зимний гость (один бросок на сессию)', () => {
  it('границы: 15 % снегирь, 15 % снеговик, 15 % белка, 55 % никого', async () => {
    const { chooseWinterGuest } = await import('../winter/winterGuest');
    const n = { bullfinch: 0, snowman: 0, squirrel: 0, none: 0 };
    for (let i = 0; i < 10_000; i++) n[chooseWinterGuest(() => i / 10_000) ?? 'none']++;
    expect(n).toEqual({ bullfinch: 1500, snowman: 1500, squirrel: 1500, none: 5500 });
    expect(chooseWinterGuest(() => 0.15)).toBe('snowman');
    expect(chooseWinterGuest(() => 0.45)).toBeNull();
  });
});
