import { useState } from 'react';
import { useStore } from '../app/store';
import { CATEGORIES } from '../data/catalog';
import { ALLERGENS } from '../domain/allergens';
import { todayISO, uid } from '../domain/dates';
import type { MealType, Product, Role } from '../domain/types';
import { Sheet } from '../ui/Sheet';

const ROLES: { id: Role; label: string; meals: MealType[] }[] = [
  { id: 'meal', label: 'Готовое блюдо целиком', meals: ['lunch', 'dinner'] },
  { id: 'main', label: 'Мясо, птица или рыба без гарнира', meals: ['lunch', 'dinner'] },
  { id: 'side', label: 'Гарнир', meals: ['lunch', 'dinner'] },
  { id: 'veg', label: 'Овощи', meals: ['lunch', 'dinner'] },
  { id: 'salad', label: 'Салат', meals: ['lunch', 'dinner'] },
  { id: 'soup', label: 'Суп', meals: ['lunch', 'dinner'] },
  { id: 'sandwich', label: 'Сэндвич', meals: ['breakfast', 'lunch', 'snack'] },
  { id: 'breakfast', label: 'Завтрак', meals: ['breakfast'] },
  { id: 'dairy', label: 'Молочный или белковый продукт', meals: ['breakfast', 'snack'] },
  { id: 'snack', label: 'Перекус', meals: ['snack'] },
  { id: 'fruit', label: 'Фрукты или ягоды', meals: ['snack', 'breakfast'] },
  { id: 'dessert', label: 'Десерт', meals: ['snack'] },
  { id: 'bread', label: 'Хлеб', meals: ['breakfast', 'lunch', 'dinner'] },
  { id: 'drink', label: 'Напиток', meals: ['breakfast', 'snack'] },
];

const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

export function AddProductSheet({ onClose, onSaved, existing }: { onClose: () => void; onSaved?: (p: Product) => void; existing?: Product }) {
  const { update, toast } = useStore();
  const [name, setName] = useState(existing?.name ?? '');
  const [weight, setWeight] = useState(existing ? String(existing.packageWeight) : '');
  const [per, setPer] = useState<'100' | 'pack'>('100');
  const [kcal, setKcal] = useState(existing?.per100.kcal?.toString() ?? '');
  const [prot, setProt] = useState(existing?.per100.protein?.toString() ?? '');
  const [fat, setFat] = useState(existing?.per100.fat?.toString() ?? '');
  const [carbs, setCarbs] = useState(existing?.per100.carbs?.toString() ?? '');
  const [fiber, setFiber] = useState(existing?.per100.fiber?.toString() ?? '');
  const [role, setRole] = useState<Role>(existing?.role ?? 'meal');
  const [category, setCategory] = useState(existing?.category ?? 'Горячие блюда');
  const [hot, setHot] = useState(existing ? existing.serve === 'hot' : false);
  const [allergens, setAllergens] = useState<string[]>(existing?.allergens ?? []);
  const [error, setError] = useState('');

  const save = () => {
    const w = num(weight);
    const k = num(kcal);
    if (!name.trim()) return setError('Укажи название.');
    if (!w || w <= 0) return setError('Укажи вес упаковки или порции в граммах.');
    if (k == null || !Number.isFinite(k) || k < 0) return setError('Укажи калорийность числом.');
    if (!Number.isFinite(w) || w > 5000) return setError('Вес должен быть числом не больше 5000 г.');
    const f = per === 'pack' ? 100 / w : 1;
    const scale = (v: number | null) => (v == null ? null : Math.round(v * f * 10) / 10);
    // Проверяем правдоподобие на 100 г: опечатка (лишний ноль) иначе испортит дневник и рекомендации
    const macros = [num(prot), num(fat), num(carbs), num(fiber)];
    if (macros.some((x) => x != null && (!Number.isFinite(x) || x < 0))) return setError('Белки, жиры, углеводы и клетчатка должны быть неотрицательными числами или пустыми.');
    const m100 = macros.map(scale);
    if ((scale(k) ?? 0) > 900) return setError('Больше 900 ккал на 100 г не бывает. Проверь число и переключатель «На 100 г / На упаковку».');
    if (m100.some((x) => (x ?? 0) > 100) || (m100[0] ?? 0) + (m100[1] ?? 0) + (m100[2] ?? 0) > 100) return setError('Белков, жиров и углеводов вместе не может быть больше 100 г на 100 г: проверь числа и переключатель «На 100 г / На упаковку».');
    const r = ROLES.find((x) => x.id === role)!;
    const p: Product = {
      id: existing?.id ?? `user-${uid()}`, store: 'user', name: name.trim(), manufacturer: null, category, role, meals: r.meals, cuisine: null,
      serve: hot ? 'hot' : 'cold', packageWeight: w,
      per100: { kcal: scale(k), protein: scale(num(prot)) ?? null, fat: scale(num(fat)), carbs: scale(num(carbs)), fiber: scale(num(fiber)) },
      price: null, url: null, allergens, allergensKnown: false, heating: hot ? 'recommended' : 'none', heatingInstructions: null, airfryer: 'unknown',
      portionable: w >= 200, source: 'Введено пользователем', checkedAt: todayISO(), reliability: 'user',
    };
    update((d) => ({ ...d, userProducts: existing ? d.userProducts.map((x) => (x.id === p.id ? p : x)) : [...d.userProducts, p] }));
    toast(existing ? 'Продукт обновлён' : 'Продукт сохранён в личную базу');
    onSaved?.(p);
    onClose();
  };

  return (
    <Sheet title={existing ? 'Изменить продукт' : 'Свой продукт'} onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Обязательно: название, вес и калорийность. Остальное по желанию, незаполненные значения будут считаться неизвестными, а не нулевыми.</p>
        <label className="field">Название<input autoComplete="off" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Сырники с изюмом" /></label>
        <label className="field">Вес упаковки или порции, г<input autoComplete="off" className="input" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
        <div className="segmented" role="group" aria-label="Значения указаны">
          <button aria-pressed={per === '100'} onClick={() => setPer('100')}>На 100 г</button>
          <button aria-pressed={per === 'pack'} onClick={() => setPer('pack')}>На упаковку</button>
        </div>
        <div className="grid2">
          <label className="field">Ккал<input autoComplete="off" className="input" inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} /></label>
          <label className="field">Белки, г<input autoComplete="off" className="input" inputMode="decimal" value={prot} onChange={(e) => setProt(e.target.value)} placeholder="не знаю" /></label>
          <label className="field">Жиры, г<input autoComplete="off" className="input" inputMode="decimal" value={fat} onChange={(e) => setFat(e.target.value)} placeholder="не знаю" /></label>
          <label className="field">Углеводы, г<input autoComplete="off" className="input" inputMode="decimal" value={carbs} onChange={(e) => setCarbs(e.target.value)} placeholder="не знаю" /></label>
          <label className="field">Клетчатка, г<input autoComplete="off" className="input" inputMode="decimal" value={fiber} onChange={(e) => setFiber(e.target.value)} placeholder="не знаю" /></label>
        </div>
        <label className="field">Что это<select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
        <label className="field">Категория<select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="check"><input autoComplete="off" type="checkbox" checked={hot} onChange={(e) => setHot(e.target.checked)} />Обычно ем тёплым (нужен разогрев)</label>
        <div className="small muted">Аллергены с упаковки</div>
        <div className="chips wrap">{ALLERGENS.map((a) => <button key={a} className="chip" aria-pressed={allergens.includes(a)} onClick={() => setAllergens((x) => (x.includes(a) ? x.filter((y) => y !== a) : [...x, a]))}>{a}</button>)}</div>
        <p className="tiny muted" style={{ margin: 0 }}>Распознавание этикетки по фото и сканирование штрихкодов пока не реализованы: бесплатное локальное распознавание русского текста работает ненадёжно, поэтому оставлен ручной ввод.</p>
        {error && <p className="note" role="alert" style={{ margin: 0 }}>{error}</p>}
        <button className="btn block" onClick={save}>Сохранить</button>
      </div>
    </Sheet>
  );
}
