import { useEffect, useRef, useState } from 'react';
import { checkCode } from '../../domain/barcodes';
import { createGate } from './gate';
import { loadDecoder, type Decode } from './decoder';

export type ScanProblem = 'denied' | 'nocamera' | 'unsupported' | 'busy' | 'decoder' | null;

export const PROBLEM_TEXT: Record<Exclude<ScanProblem, null>, string> = {
  denied: 'Нет доступа к камере. Его можно разрешить в настройках телефона (на iPhone: Настройки → Safari → Камера), а пока введи цифры под штрихкодом.',
  nocamera: 'Камера не найдена. Введи цифры под штрихкодом.',
  unsupported: 'Этот браузер не даёт доступ к камере. Введи цифры под штрихкодом.',
  busy: 'Камера занята другим приложением. Закрой его и попробуй снова, или введи цифры.',
  decoder: 'Не получилось запустить распознавание. Введи цифры под штрихкодом.',
};

/** Ошибка getUserMedia → понятная причина */
export function problemOf(e: unknown): Exclude<ScanProblem, null> {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'denied';
  if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'DevicesNotFoundError') return 'nocamera';
  if (n === 'NotReadableError' || n === 'AbortError' || n === 'TrackStartError') return 'busy';
  return 'unsupported';
}

export const cameraAvailable = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** Только видео с задней камеры. Микрофон не запрашивается. */
export const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
};

/** Рамка: доля видимой части окна камеры. Распознаётся то, что внутри рамки (с небольшим запасом). */
const AREA = { w: 0.86, h: 0.62 };

/**
 * Какая часть кадра видна в окне камеры (видео заполняет окно с обрезкой, object-fit: cover),
 * и её центральная доля — в пикселях кадра.
 */
export function visibleArea(vw: number, vh: number, cw: number, ch: number, fw = AREA.w, fh = AREA.h) {
  const scale = Math.max(cw / vw, ch / vh);
  const w = Math.min(vw, cw / scale) * Math.min(1, fw + 0.08), h = Math.min(vh, ch / scale) * Math.min(1, fh + 0.1);
  return { sx: (vw - w) / 2, sy: (vh - h) / 2, sw: w, sh: h };
}
/** Ширина кадра для декодера: меньше — быстрее, штрихкод при этом читается */
const DECODE_W = 720;

/**
 * Живая камера со сканированием. Камера включается только здесь (окно сканера открыто) и выключается
 * при размонтировании, сворачивании приложения и уходе со страницы. Кадры не сохраняются и не отправляются.
 */
export function BarcodeScanner({ onDetected, onProblem, ignore = null }: { onDetected: (code: string) => void; onProblem: (p: Exclude<ScanProblem, null>) => void; ignore?: string | null }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [torch, setTorch] = useState<null | boolean>(null); // null — фонарика нет
  const [starting, setStarting] = useState(true);
  const cb = useRef({ onDetected, onProblem });
  cb.current = { onDetected, onProblem };

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let decode: Decode | null = null;
    const gate = createGate({ ignore, now: performance.now() });
    const canvas = document.createElement('canvas');
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });

    const stop = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
      if (video.current) video.current.srcObject = null;
      setTorch(null);
    };

    const tick = async () => {
      timer = null;
      const v = video.current;
      if (!alive || !v || !decode || !ctx2d || !stream.current) return;
      if (v.readyState >= 2 && v.videoWidth) {
        const box = v.getBoundingClientRect();
        const { sx, sy, sw, sh } = visibleArea(v.videoWidth, v.videoHeight, box.width || v.videoWidth, box.height || v.videoHeight);
        const k = Math.min(1, DECODE_W / sw);
        canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
        ctx2d.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        let text: string | null = null;
        try {
          const found = await decode(ctx2d.getImageData(0, 0, canvas.width, canvas.height));
          const c = found.map(checkCode).find((x) => x.ok);
          text = c && c.ok ? c.code : null;
        } catch { text = null; }
        if (!alive) return;
        const hit = gate.push(text, performance.now());
        if (hit) { try { navigator.vibrate?.(40); } catch { /* нет вибрации */ } cb.current.onDetected(hit); }
      }
      if (alive && stream.current) timer = setTimeout(() => { void tick(); }, 120);
    };

    const start = async () => {
      if (!cameraAvailable()) { cb.current.onProblem('unsupported'); return; }
      setStarting(true);
      try {
        // Камера и декодер запускаются одновременно; разрешение на камеру спрашивается только сейчас
        const [s, d] = await Promise.all([
          navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS),
          loadDecoder().catch(() => null),
        ]);
        if (!alive) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (!d) { stop(); cb.current.onProblem('decoder'); return; }
        decode = d;
        const v = video.current;
        if (v) {
          v.srcObject = s;
          await v.play().catch(() => undefined);
        }
        const track = s.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
        setTorch(caps.torch ? false : null);
        setStarting(false);
        void tick();
      } catch (e) {
        if (!alive) return;
        stop();
        cb.current.onProblem(problemOf(e));
      }
    };

    // Свернули приложение — камеру выключаем; вернулись в окно сканера — включаем снова
    const vis = () => {
      if (document.visibilityState === 'hidden') stop();
      else if (alive && !stream.current) void start();
    };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', stop);
    void start();
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- ignore нужен только при запуске

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch { setTorch(null); }
  };

  return (
    <div className="scanner" data-testid="barcode-scanner">
      <video ref={video} className="scanner-video" playsInline muted autoPlay aria-label="Камера" />
      <div className="scanner-frame" aria-hidden="true" style={{ width: `${AREA.w * 100}%`, height: `${AREA.h * 100}%` }} />
      <div className="scanner-hint small">{starting ? 'Включаю камеру…' : 'Наведи на штрихкод'}</div>
      {torch !== null && (
        <button type="button" className="btn ghost small scanner-torch" aria-pressed={torch} onClick={() => void toggleTorch()}>{torch ? 'Фонарик выкл.' : 'Фонарик'}</button>
      )}
    </div>
  );
}
