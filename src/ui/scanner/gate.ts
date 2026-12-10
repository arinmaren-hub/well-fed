/**
 * Защита от повторов: код принимается, когда его прочитали в двух кадрах подряд (меньше ложных срабатываний),
 * и тот же код не срабатывает снова, пока камера на него смотрит, и ещё cooldown после этого.
 */
export function createGate(opts: { hits?: number; cooldownMs?: number; ignore?: string | null; now?: number } = {}) {
  const need = opts.hits ?? 2;
  const cooldown = opts.cooldownMs ?? 3000;
  let last = '';
  let streak = 0;
  // «Сканировать другой»: только что найденный код не срабатывает снова, пока камера на него смотрит
  let fired = opts.ignore ?? '';
  let firedAt = opts.ignore ? (opts.now ?? 0) : -Infinity;
  return {
    /** Результат одного кадра (null — ничего не прочитано). Возвращает код, если пора сработать. */
    push(code: string | null, now: number): string | null {
      if (!code) { streak = 0; last = ''; return null; }
      if (code === fired && now - firedAt < cooldown) { firedAt = now; return null; }
      streak = code === last ? streak + 1 : 1;
      last = code;
      if (streak < need) return null;
      fired = code; firedAt = now; streak = 0; last = '';
      return code;
    },
    reset() { last = ''; streak = 0; fired = ''; firedAt = -Infinity; },
  };
}
