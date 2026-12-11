// Сезонное зимнее оформление (временный косметический слой, см. README.md рядом).
// Только календарная дата устройства: 1 декабря — 15 января включительно, 16 января оформление снимается.
// Час начала дня из настроек (5:00) здесь сознательно НЕ учитывается: это не «день дневника», а календарь.

export function isWinterSeason(d: Date = new Date()): boolean {
  const m = d.getMonth(); // 0 = январь, 11 = декабрь
  return m === 11 || (m === 0 && d.getDate() <= 15);
}

/** Миллисекунды до ближайшей локальной полуночи (когда сезон может смениться). */
export function msToNextLocalMidnight(d: Date = new Date()): number {
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return Math.max(1000, next.getTime() - d.getTime());
}
