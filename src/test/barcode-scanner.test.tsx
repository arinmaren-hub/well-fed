// Сканер штрихкодов (фаза 2): камера только по открытию окна, без микрофона; дорожки камеры останавливаются
// при найденном коде, переходе к вводу цифр, закрытии окна и сворачивании; отказ в доступе → ввод цифр; без повторов.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StoreProvider } from '../app/store';
import { BarcodeSheet } from '../ui/BarcodeSheet';
import { createGate } from '../ui/scanner/gate';
import { problemOf, visibleArea } from '../ui/scanner/BarcodeScanner';
import { testData } from './fixtures';

vi.mock('../ui/scanner/decoder', () => ({ loadDecoder: () => Promise.resolve(async () => []) }));

type FakeTrack = { kind: string; readyState: string; stop: () => void; getCapabilities: () => object; applyConstraints: (c: unknown) => Promise<void> };
let tracks: FakeTrack[] = [];
let calls: MediaStreamConstraints[] = [];
let fail: Error | null = null;
const live = () => tracks.filter((t) => t.readyState === 'live').length;

beforeEach(() => {
  tracks = []; calls = []; fail = null;
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async (c: MediaStreamConstraints) => {
        calls.push(c);
        if (fail) throw fail;
        const t: FakeTrack = { kind: 'video', readyState: 'live', stop() { this.readyState = 'ended'; }, getCapabilities: () => ({ torch: true }), applyConstraints: vi.fn(async () => undefined) };
        tracks.push(t);
        return { getTracks: () => [t], getVideoTracks: () => [t] } as unknown as MediaStream;
      }),
    },
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: () => Promise.resolve() });
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, get() { return null; }, set() { /* jsdom */ } });
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
afterEach(() => { cleanup(); delete (navigator as unknown as Record<string, unknown>).mediaDevices; });

const mount = (props: Partial<Parameters<typeof BarcodeSheet>[0]> = {}) => render(<StoreProvider initial={testData()}><BarcodeSheet onClose={() => undefined} onAddToCart={() => undefined} {...props} /></StoreProvider>);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('Камера', () => {
  it('включается только при открытии окна, задняя, без микрофона; фонарик, если есть', async () => {
    expect(calls).toHaveLength(0);
    mount();
    await flush();
    expect(calls).toEqual([{ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }]);
    expect(live()).toBe(1);
    expect(screen.getByTestId('barcode-scanner')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Фонарик' }));
    await flush();
    expect(tracks[0].applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
  });
  it('«Ввести цифры вручную» выключает камеру, «Сканировать камерой» включает снова', async () => {
    mount();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Ввести цифры вручную' }));
    expect(live()).toBe(0);
    expect(screen.getByLabelText(/Цифры под штрихкодом/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сканировать камерой' }));
    await flush();
    expect(live()).toBe(1);
  });
  it('закрытие окна и сворачивание приложения выключают камеру', async () => {
    const r = mount();
    await flush();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(live()).toBe(0);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(live()).toBe(1);
    r.unmount();
    expect(live()).toBe(0);
  });
  it('отказ в доступе: понятное сообщение и ввод цифр; повторно камеру не просит', async () => {
    fail = Object.assign(new Error('x'), { name: 'NotAllowedError' });
    mount();
    await flush();
    expect(screen.getByRole('status').textContent).toMatch(/Нет доступа к камере/);
    expect(screen.getByLabelText(/Цифры под штрихкодом/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Сканировать камерой' })).toBeNull();
    expect(calls).toHaveLength(1);
  });
  it('без камеры в браузере сразу ввод цифр; код из Настроек открывается без камеры', async () => {
    delete (navigator as unknown as Record<string, unknown>).mediaDevices;
    mount();
    await flush();
    expect(screen.queryByTestId('barcode-scanner')).toBeNull();
    expect(screen.getByLabelText(/Цифры под штрихкодом/)).toBeTruthy();
  });
  it('с готовым кодом камера не включается', async () => {
    mount({ initialCode: '4606779762109' });
    await flush();
    expect(calls).toHaveLength(0);
  });
});

describe('Без повторов', () => {
  it('код принимается после двух кадров подряд и не срабатывает снова, пока на него смотрят', () => {
    const g = createGate({ cooldownMs: 3000 });
    expect(g.push('A', 0)).toBeNull();
    expect(g.push('A', 100)).toBe('A');
    expect(g.push('A', 200)).toBeNull();
    expect(g.push('A', 2900)).toBeNull();
    expect(g.push('A', 5800)).toBeNull(); // всё ещё в кадре: ожидание продлевается
    expect(g.push(null, 6000)).toBeNull();
    expect(g.push('A', 9100)).toBeNull();
    expect(g.push('A', 9200)).toBe('A');
    expect(g.push('B', 9300)).toBeNull();
    expect(g.push('B', 9400)).toBe('B');
  });
  it('случайный кадр с другим кодом не срабатывает', () => {
    const g = createGate();
    expect(g.push('A', 0)).toBeNull();
    expect(g.push('B', 100)).toBeNull();
    expect(g.push('A', 200)).toBeNull();
  });
  it('«Сканировать другой»: только что найденный код не срабатывает сразу', () => {
    const g = createGate({ ignore: 'A', now: 0, cooldownMs: 3000 });
    expect(g.push('A', 100)).toBeNull();
    expect(g.push('A', 200)).toBeNull();
    expect(g.push('B', 300)).toBeNull();
    expect(g.push('B', 400)).toBe('B');
  });
});

describe('Мелочи', () => {
  it('причины ошибок камеры', () => {
    expect(problemOf({ name: 'NotAllowedError' })).toBe('denied');
    expect(problemOf({ name: 'NotFoundError' })).toBe('nocamera');
    expect(problemOf({ name: 'NotReadableError' })).toBe('busy');
    expect(problemOf(new TypeError('x'))).toBe('unsupported');
  });
  it('распознаётся видимая часть кадра', () => {
    // Портретный кадр 720×1280 в окне 358×220: видна полоса по центру
    const a = visibleArea(720, 1280, 358, 220);
    expect(a.sw).toBeLessThanOrEqual(720);
    expect(a.sh).toBeLessThan(720 * 220 / 358 + 1);
    expect(a.sx).toBeGreaterThanOrEqual(0);
    expect(a.sy).toBeGreaterThan(400);
  });
});
