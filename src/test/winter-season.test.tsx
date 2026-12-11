// Зимнее оформление: границы сезона по календарю устройства, смена года, переход в полночь без перезапуска,
// украшения не видны диктору и не принимают касаний.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { isWinterSeason, msToNextLocalMidnight } from '../winter/season';
import { useWinterTheme } from '../winter/useWinterTheme';
import { WinterLayer } from '../winter/WinterLayer';
import { WinterSnowCap, WinterSnowflake, WinterSparkle } from '../winter/WinterDecor';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe('isWinterSeason', () => {
  it.each([
    [at(2026, 11, 30, 23, 59), false],
    [at(2026, 12, 1, 0, 0), true],
    [at(2026, 12, 11), true],
    [at(2026, 12, 31, 23, 59), true],
    [at(2027, 1, 1, 0, 0), true],
    [at(2027, 1, 15, 23, 59), true],
    [at(2027, 1, 16, 0, 0), false],
    [at(2027, 2, 1), false],
    [at(2027, 7, 15), false],
    [at(2028, 1, 15), true], // високосный год — та же граница
    [at(2028, 1, 16), false],
  ])('%s → %s', (d, want) => expect(isWinterSeason(d)).toBe(want));

  it('считает до локальной полуночи', () => {
    expect(msToNextLocalMidnight(at(2027, 1, 15, 23, 59))).toBe(60_000);
  });
});

function Probe() { return <span data-testid="w">{useWinterTheme() ? 'on' : 'off'}</span>; }

describe('useWinterTheme', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('15 → 16 января: оформление снимается в полночь, даже если приложение не закрывали', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(at(2027, 1, 15, 23, 58));
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('w').textContent).toBe('on');
    expect(document.documentElement.hasAttribute('data-winter')).toBe(true);
    act(() => { vi.advanceTimersByTime(3 * 60_000); });
    expect(getByTestId('w').textContent).toBe('off');
    expect(document.documentElement.hasAttribute('data-winter')).toBe(false);
  });

  it('30 ноября → 1 декабря: включается в полночь', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(at(2026, 11, 30, 23, 59, ));
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('w').textContent).toBe('off');
    act(() => { vi.advanceTimersByTime(2 * 60_000); });
    expect(getByTestId('w').textContent).toBe('on');
  });

  it('31 декабря → 1 января: остаётся включённым через смену года', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(at(2026, 12, 31, 23, 59));
    const { getByTestId } = render(<Probe />);
    act(() => { vi.advanceTimersByTime(5 * 60_000); });
    expect(new Date().getFullYear()).toBe(2027);
    expect(getByTestId('w').textContent).toBe('on');
  });

  it('после сна устройства: проверка при возвращении в приложение', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(2027, 1, 15, 22, 0));
    const { getByTestId } = render(<Probe />);
    vi.setSystemTime(at(2027, 1, 16, 9, 0));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(getByTestId('w').textContent).toBe('off');
  });
});

describe('украшения', () => {
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('скрыты от диктора и не принимают касаний', () => {
    const { container } = render(<div><WinterSnowCap /><WinterSnowCap variant="ridge" /><WinterSnowflake /><WinterSparkle /></div>);
    const els = container.querySelectorAll('.wf-winter');
    expect(els.length).toBe(4);
    els.forEach((e) => {
      expect(e.getAttribute('aria-hidden')).toBe('true');
      expect(e.textContent).toBe('');
      expect(e.querySelector('button, a, input, [tabindex]')).toBeNull();
    });
  });

  it('слой кладёт украшения в карточки и убирает их вне сезона', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(2026, 12, 11));
    const main = document.createElement('main');
    main.className = 'app';
    main.innerHTML = '<div class="stack-l"><div class="topbar"><span class="logo">well fed</span></div><section class="hero"><h2>Идея</h2></section><nav class="actions"><button class="action primary">Что мне поесть?</button></nav></div>';
    document.body.append(main);
    const r = render(<WinterLayer tab="today" />);
    const hero = main.querySelector('.hero')!;
    expect(hero.querySelector('.wf-winter-cap')).not.toBeNull();
    expect(hero.hasAttribute('data-wf-winter-host')).toBe(true);
    expect(main.querySelector('.logo .wf-winter-sparkle')).not.toBeNull();
    expect(main.querySelector('.action.primary')!.textContent).toBe('Что мне поесть?');
    r.unmount();
    expect(main.querySelector('.wf-winter')).toBeNull();
    expect(hero.hasAttribute('data-wf-winter-host')).toBe(false);

    vi.setSystemTime(at(2027, 1, 16));
    render(<WinterLayer tab="today" />);
    expect(main.querySelector('.wf-winter')).toBeNull();
    main.remove();
  });
});
