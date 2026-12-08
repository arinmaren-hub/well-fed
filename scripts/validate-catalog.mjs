// Проверка каталогов магазинов перед сборкой. Запуск: npm run validate:catalog
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../src/data/stores/', import.meta.url);
const ROLES = ['meal', 'main', 'side', 'veg', 'salad', 'soup', 'sandwich', 'breakfast', 'dairy', 'snack', 'fruit', 'bread', 'dessert', 'drink', 'treat'];
const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'];
const REL = ['verified', 'approximate', 'user', 'demo'];
let errors = 0;
const ids = new Set();
const err = (f, id, m) => { errors++; console.error(`✗ ${f} ${id}: ${m}`); };

for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const cat = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  if (!cat.store?.id || !Array.isArray(cat.products)) { err(f, '-', 'нет store.id или products'); continue; }
  for (const p of cat.products) {
    const id = p.id ?? '?';
    if (ids.has(id)) err(f, id, 'повторяющийся id');
    ids.add(id);
    if (!p.name) err(f, id, 'нет названия');
    if (!(p.packageWeight > 0)) err(f, id, 'вес упаковки должен быть > 0');
    if (!ROLES.includes(p.role)) err(f, id, `неизвестная роль ${p.role}`);
    if (!Array.isArray(p.meals) || !p.meals.every((m) => MEALS.includes(m))) err(f, id, 'неверный список приёмов пищи');
    if (!REL.includes(p.reliability)) err(f, id, 'неверный статус достоверности');
    if (p.piece != null && !(typeof p.piece === 'object' && typeof p.piece.unit === 'string' && p.piece.grams > 0)) err(f, id, 'piece должен быть {unit, grams}');
    if (p.url != null && !/^https:\/\//.test(p.url)) err(f, id, 'ссылка должна начинаться с https://');
    const n = p.per100 ?? {};
    if (!(typeof n.kcal === 'number' && n.kcal >= 0 && n.kcal <= 900)) err(f, id, 'калорийность на 100 г вне диапазона');
    if (p.store === 'azbuka' || f.includes('azbuka')) { const s = (n.protein ?? 0) + (n.fat ?? 0) + (n.carbs ?? 0); if (s > 100.5) err(f, id, `Б+Ж+У = ${s.toFixed(1)} г на 100 г — физически невозможно, проверь карточку`); }
    for (const k of ['protein', 'fat', 'carbs', 'fiber']) if (n[k] != null && !(typeof n[k] === 'number' && n[k] >= 0 && n[k] <= 100)) err(f, id, `${k} вне диапазона`);
    if (n.protein != null && n.fat != null && n.carbs != null) {
      const est = n.protein * 4 + n.fat * 9 + n.carbs * 4;
      if (Math.abs(est - n.kcal) > Math.max(60, n.kcal * 0.3)) console.warn(`! ${f} ${id}: калорийность ${n.kcal} заметно расходится с БЖУ (${Math.round(est)}) — проверь карточку`);
    }
    if (p.reliability === 'verified' && !p.url) err(f, id, 'у проверенного товара должна быть ссылка на источник');
    if (!p.source || !p.checkedAt) err(f, id, 'нет источника или даты проверки');
  }
  console.log(`✓ ${f}: ${cat.products.length} позиций`);
}
if (errors) { console.error(`Найдено ошибок: ${errors}`); process.exit(1); }
