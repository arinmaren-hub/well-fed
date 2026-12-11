// Быстрый ввод съеденного (1.25.0): одна плавающая «+» слева внизу на всех пяти экранах → окно «Что съедено?».
// Пишешь как говоришь («2 хурмы, творог с ложкой мёда»), приложение раскладывает фразу на продукты и количества,
// каждую строку можно поправить, и только после «Записать» всё попадает в дневник (с отменой).
// Без микрофона, диктовки и распознавания голоса: только текст. Ничего не отправляется наружу.
import { useMemo, useRef, useState } from 'react';
import { currentMeal, logCombo, quickEstimate } from '../app/actions';
import { useStore } from '../app/store';
import { referenceProducts } from '../data/reference';
import { nowTime, todayISO, uid } from '../domain/dates';
import { plural, fmtCount } from '../domain/naturalUnits';
import { displayName, nutrientsFor } from '../domain/nutrition';
import { candidates, itemGrams, itemOpt, resolveText, switchProduct, type DraftItem, type ResolveCtx } from '../domain/quickResolve';
import { MEAL_LABEL, MEAL_SHARE } from '../domain/targets';
import type { AppData, DiaryEntry, MealType, Product } from '../domain/types';
import { AddProductSheet } from '../screens/AddProduct';
import { Icon } from './Icon';
import { SearchBox } from './ProductSearch';
import { Sheet } from './Sheet';

/** Круглая «+» над навигацией. Прячется при клавиатуре и открытом окне (класс sheet-hide). */
export function QuickAddButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button className="quick-add sheet-hide" data-testid="quick-add" aria-label="Записать съеденное" onClick={onOpen}>
      <Icon name="plus" />
    </button>
  );
}

/** Недавние приёмы пищи из нескольких продуктов (одна запись — одно действие): быстрый повтор. */
export function recentMeals(diary: DiaryEntry[], limit = 4): { label: string; items: { productId: string; grams: number }[] }[] {
  const groups = new Map<string, DiaryEntry[]>();
  for (const e of diary) {
    if (!e.productId || !e.grams || e.source === 'skip') continue;
    const k = e.txId ?? `${e.date}|${e.meal}|${e.time}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const seen = new Set<string>();
  const out: { label: string; items: { productId: string; grams: number }[] }[] = [];
  for (const g of [...groups.values()].reverse()) {
    const sig = g.map((e) => e.productId).sort().join('+');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ label: g.map((e) => shortLabel(e.name)).join(' + '), items: g.map((e) => ({ productId: e.productId!, grams: e.grams! })) });
    if (out.length >= limit) break;
  }
  return out;
}
const shortLabel = (name: string) => name.replace(/,.*$/, '').replace(/\s*«.*?»\s*/g, ' ').trim();

const amountText = (d: DraftItem) => {
  const o = itemOpt(d);
  if (o.id === 'g' || o.id === 'ml') return `${Math.round(d.count)} ${o.forms[0]}`;
  const size = o.sizeOf && o.sizeLabel ? ` (${o.sizeLabel.toLowerCase()})` : '';
  const k = Number.isInteger(d.count) ? d.count : 2;
  return `${fmtCount(d.count)} ${plural(k, o.forms)}${size}`;
};

export function QuickEntrySheet({ onClose, onList }: { onClose: () => void; onList?: () => void }) {
  const { data, products, product, commit } = useStore();
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<DraftItem[] | null>(null);
  const [meal, setMeal] = useState<MealType>(currentMeal());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const ctx: ResolveCtx = useMemo(() => ({ products: products.filter((p) => p.availability !== 'discontinued' || data.fridge.some((f) => f.productId === p.id)), reference: referenceProducts(), data }), [products, data]);
  const recents = useMemo(() => recentMeals(data.diary), [data.diary]);

  const next = () => { if (!text.trim()) return; setDraft(resolveText(text, ctx)); inputRef.current?.blur(); };
  const fromRecent = (items: { productId: string; grams: number }[]) => {
    setDraft(items.map((i): DraftItem | null => {
      const p = product(i.productId);
      if (!p) return null;
      const base: DraftItem = { key: uid(), raw: p.name, product: null, alternatives: [], opts: [], optId: 'g', count: 0 };
      const d = switchProduct({ ...base, opts: [{ id: 'g', forms: ['г', 'г', 'г'], grams: 1 }], optId: 'g', count: i.grams }, p);
      return { ...d, alternatives: [] as Product[] };
    }).filter((x): x is DraftItem => !!x));
  };

  return (
    <Sheet title="Что съедено?" onClose={onClose}>
      {draft ? (
        <Review draft={draft} setDraft={setDraft} meal={meal} setMeal={setMeal} ctx={ctx} onBack={() => setDraft(null)} onDone={(d, items) => {
          commit((s) => record(s, d, items, meal, product), items.length > 1 ? `Записала ${items.length} ${plural(items.length, ['продукт', 'продукта', 'продуктов'])}` : 'Записала', `quick:${meal}:${items.map((i) => `${i.product?.id ?? i.raw}x${itemGrams(i)}`).join(',')}`);
          onClose();
        }} />
      ) : (
        <div className="stack">
          <label className="field">
            <span className="small muted">Напиши, как обычно говоришь: что и сколько</span>
            <textarea ref={inputRef} className="input" data-testid="quick-text" rows={2} autoComplete="off" autoCorrect="on" enterKeyHint="go" value={text}
              placeholder="Например: 2 хурмы, творог с ложкой мёда"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); next(); } }} />
          </label>
          {/* Нажатие не снимает фокус с поля до разбора: иначе клавиатура закрывается, окно меняет высоту и касание «теряется» */}
          <button className="btn block" disabled={!text.trim()} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={next}>Дальше</button>
          {recents.length > 0 && (
            <>
              <div className="small muted">Недавнее</div>
              <div className="chips wrap">
                {recents.map((r) => <button key={r.label} className="chip" onClick={() => fromRecent(r.items)}>{r.label}</button>)}
              </div>
            </>
          )}
          <div className="row wrap small muted" style={{ gap: 6, alignItems: 'center' }}>
            <span>Не помню точно:</span>
            {([['Лёгкий', 0.7], ['Обычный', 1], ['Плотный', 1.4]] as const).map(([l, k]) => (
              <button key={l} className="chip" onClick={() => {
                const m = currentMeal();
                commit((d) => quickEstimate(d, m, Math.round(d.profile!.calorieTarget * MEAL_SHARE[m] * k), `${l} ${MEAL_LABEL[m].toLowerCase()} (примерно)`), 'Записала примерно');
                onClose();
              }}>{l}</button>
            ))}
          </div>
          {onList && <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={onList}>Выбрать из списка</button>}
        </div>
      )}
    </Sheet>
  );
}

/** Записать черновик: найденное — как обычно (со списанием из холодильника), ненайденное — с неизвестной калорийностью. */
export function record(d: AppData, all: DraftItem[], items: DraftItem[], meal: MealType, find: (id: string) => Product | undefined, today = todayISO()): AppData {
  void all;
  const known = items.filter((i) => i.product && itemGrams(i) > 0).map((i) => ({ productId: i.product!.id, grams: itemGrams(i) }));
  const local = new Map(items.filter((i) => i.product).map((i) => [i.product!.id, i.product!]));
  let next = logCombo(d, known, meal, (id) => find(id) ?? local.get(id), today);
  const unknown: DiaryEntry[] = items.filter((i) => !i.product).map((i) => ({
    id: uid(), date: today, time: nowTime(), meal, productId: null, name: i.missing ?? i.raw, grams: null,
    nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null },
    approximate: true, source: 'estimate',
  }));
  if (unknown.length) next = { ...next, diary: [...next.diary, ...unknown] };
  return next;
}

function Review({ draft, setDraft, meal, setMeal, ctx, onBack, onDone }: {
  draft: DraftItem[]; setDraft: (d: DraftItem[]) => void; meal: MealType; setMeal: (m: MealType) => void; ctx: ResolveCtx;
  onBack: () => void; onDone: (all: DraftItem[], items: DraftItem[]) => void;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  const set = (k: string, f: (d: DraftItem) => DraftItem | null) => setDraft(draft.map((d) => (d.key === k ? f(d) : d)).filter((d): d is DraftItem => !!d));
  const total = draft.reduce((s, d) => s + (d.product ? nutrientsFor(d.product, itemGrams(d)).kcal : 0), 0);
  const unknown = draft.filter((d) => !d.product);
  return (
    <div className="stack">
      {draft.length === 0 && <p className="empty">Ничего не осталось. Вернись и напиши заново.</p>}
      {draft.map((d) => (
        <div key={d.key} className="card quick-item" data-testid="quick-item" style={{ padding: 12 }}>
          <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
            <div className="grow">
              {d.product ? (
                <>
                  <div style={{ fontWeight: 600 }}>{displayName(d.product)}</div>
                  <div className="small muted">≈ {itemGrams(d)} {d.product.unit === 'ml' ? 'мл' : 'г'} · ≈ {Math.round(nutrientsFor(d.product, itemGrams(d)).kcal)} ккал{d.product.store === 'reference' ? ' · из общего справочника' : ''}</div>
                  {d.approx && <div className="small" style={{ color: 'var(--wf-warn, inherit)' }}>Проверь: «{d.raw}» нашлось не точно</div>}
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 600 }}>{d.missing ?? d.raw}</div>
                  <div className="small muted">Не нашлось. Запишу без калорий, а можно найти или добавить свой продукт</div>
                </>
              )}
            </div>
            <button className="icon-btn" aria-label={`Убрать ${d.product ? displayName(d.product) : d.raw}`} onClick={() => set(d.key, () => null)}><Icon name="close" /></button>
          </div>
          {d.product && (
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {(() => {
                const o = itemOpt(d);
                const gram = o.id === 'g' || o.id === 'ml';
                const step = gram ? (d.count >= 200 ? 50 : 10) : 0.5;
                return gram ? (
                  <label className="row" style={{ gap: 6, alignItems: 'center' }}>
                    <input className="input" style={{ width: 90 }} inputMode="numeric" aria-label="Сколько" value={String(Math.round(d.count))} onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, '')); set(d.key, (x) => ({ ...x, count: v })); }} />
                    <span>{o.forms[0]}</span>
                  </label>
                ) : (
                  <div className="qty" aria-label="Количество">
                    <button aria-label="Меньше" onClick={() => set(d.key, (x) => ({ ...x, count: Math.max(step, x.count - step) }))}>−</button>
                    <span>{amountText(d)}</span>
                    <button aria-label="Больше" onClick={() => set(d.key, (x) => ({ ...x, count: x.count + step }))}>+</button>
                  </div>
                );
              })()}
              {(() => {
                // Не больше двух переключателей меры: одна другая мера и граммы — без нагромождения кнопок
                const other = d.opts.filter((o) => !o.sizeOf && o.id !== d.optId && o.id !== (itemOpt(d).sizeOf ?? ''));
                const alt = other.find((o) => o.id !== 'g' && o.id !== 'ml');
                return [alt, other.find((o) => o.id === 'g' || o.id === 'ml')].filter((o): o is NonNullable<typeof o> => !!o);
              })().map((o) => (
                <button key={o.id} className="chip" onClick={() => set(d.key, (x) => {
                  const g = itemGrams(x);
                  const gram = o.id === 'g' || o.id === 'ml';
                  return { ...x, optId: o.id, count: gram ? g : Math.max(0.5, Math.round((g / o.grams) * 2) / 2) };
                })}>{o.id === 'g' || o.id === 'ml' ? 'Граммами' : o.forms[1].replace(/ \(.*\)$/, '').replace(/^./, (c) => c.toUpperCase())}</button>
              ))}
              {(() => {
                const o = itemOpt(d);
                const base = o.sizeOf ?? o.id;
                const order = ['Тонкий', 'Без горки', 'Обычный', 'Толстый', 'С горкой', 'Щедрый'];
                const vs = d.opts.filter((x) => x.sizeOf === base || (x.id === base && d.opts.some((y) => y.sizeOf === base)))
                  .sort((a, b) => order.indexOf(a.sizeLabel ?? 'Обычный') - order.indexOf(b.sizeLabel ?? 'Обычный'));
                return vs.length > 1 && (
                  <div className="segmented" role="group" aria-label="Размер" style={{ flex: '1 1 100%' }}>
                    {vs.map((v) => <button key={v.id} aria-pressed={v.id === d.optId} onClick={() => set(d.key, (x) => ({ ...x, optId: v.id }))}>{v.sizeLabel ?? 'Обычный'}</button>)}
                  </div>
                );
              })()}
            </div>
          )}
          <div className="row wrap" style={{ gap: 12, marginTop: 6 }}>
            <button className="link-btn" onClick={() => setPick(pick === d.key ? null : d.key)}>{d.product ? (d.alternatives.length ? 'Другой продукт' : 'Найти другой') : 'Найти'}</button>
            {!d.product && <button className="link-btn" onClick={() => setOwn(d.key)}>Свой продукт</button>}
          </div>
          {pick === d.key && <Picker item={d} ctx={ctx} onPick={(p) => { set(d.key, (x) => switchProduct(x, p)); setPick(null); }} />}
        </div>
      ))}
      <div className="segmented" role="group" aria-label="Приём пищи">
        {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <button key={m} aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
      </div>
      {draft.length > 0 && (
        <p className="small muted" style={{ margin: 0 }} data-testid="quick-total">
          Итого ≈ {Math.round(total)} ккал{unknown.length ? `, без учёта: ${unknown.map((u) => u.missing ?? u.raw).join(', ')}` : ''}
        </p>
      )}
      <div className="grid2">
        <button className="btn secondary" onClick={onBack}>Назад</button>
        <button className="btn" data-testid="quick-record" disabled={!draft.length} onClick={() => onDone(draft, draft)}><Icon name="check" />Записать</button>
      </div>
      {own && <AddProductSheet onClose={() => setOwn(null)} onSaved={(p) => { set(own, (x) => switchProduct({ ...x, raw: x.missing ?? x.raw }, p)); setOwn(null); }} />}
    </div>
  );
}

/** Выбор другого продукта: варианты из фразы и поиск. */
function Picker({ item, ctx, onPick }: { item: DraftItem; ctx: ResolveCtx; onPick: (p: Product) => void }) {
  const [q, setQ] = useState(item.product ? '' : (item.missing ?? ''));
  const list = q.trim() ? candidates(q, ctx).slice(0, 8) : item.alternatives;
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <SearchBox value={q} onChange={setQ} placeholder="Найти продукт" />
      {list.map((p) => (
        <button key={p.id} className="chip" style={{ textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '8px 14px' }} onClick={() => onPick(p)}>
          {displayName(p)}{p.store === 'reference' ? ' · справочник' : ''}
        </button>
      ))}
      {!list.length && <p className="small muted" style={{ margin: 0 }}>Ничего не нашлось.</p>}
    </div>
  );
}
