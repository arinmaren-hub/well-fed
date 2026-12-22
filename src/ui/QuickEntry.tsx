// Быстрый ввод съеденного (1.25.0): одна плавающая «+» слева внизу на всех пяти экранах → окно «Что съедено?».
// Пишешь как говоришь («2 хурмы, творог с ложкой мёда»), приложение раскладывает фразу на продукты и количества,
// каждую строку можно поправить, и только после «Записать» всё попадает в дневник (с отменой).
// Без микрофона, диктовки и распознавания голоса: только текст. Ничего не отправляется наружу.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { currentMeal, logCombo, quickEstimate, tagOrigin } from '../app/actions';
import { useStore } from '../app/store';
import { referenceProducts } from '../data/reference';
import { cafeProducts } from '../data/cafeProducts';
import { nowTime, todayISO, uid } from '../domain/dates';
import { plural, fmtCount } from '../domain/naturalUnits';
import { householdLabel } from '../domain/householdUnits';
import { displayName, nutrientsFor } from '../domain/nutrition';
import { candidates, draftAlive, suggest, draftFromStored, draftToStored, itemGrams, itemOpt, needsPackCount, resolveText, switchProduct, type DraftItem, type ResolveCtx } from '../domain/quickResolve';
import { norm } from '../domain/search';
import { FRACTIONS } from '../domain/prepared';
import { prepareDish } from '../domain/prepared';
import { declineName, dishItemsOf, expandDish, sameAsDish, saveDish, shouldOfferName, updateDishItems } from '../domain/dishes';
import { artFor, VisualChoice } from './PortionArt';
import { MEAL_LABEL, MEAL_SHARE } from '../domain/targets';
import type { AppData, DiaryEntry, EntryOrigin, MealType, Product, SavedDish } from '../domain/types';
import { AddProductSheet } from '../screens/AddProduct';
import { Icon } from './Icon';
import { SearchBox } from './ProductSearch';
import { Sheet } from './Sheet';
import { ProductSheet } from './ProductSheet';
import { storeName } from '../data/catalog';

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
export const shortLabel = (name: string) => name.replace(/,.*$/, '').replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim();

/** Короткое имя строки: начало названия и марка («Сыр полутвёрдый 45% · Сваля») — марку не прячем. */
const rowName = (p: Product) => { const b = p.brand?.replace(/[«»"]/g, ''); const s = shortLabel(displayName(p)); return b && !s.toLowerCase().includes(b.toLowerCase()) ? `${s} · ${b}` : s; };

const amountText = (d: DraftItem) => {
  const o = itemOpt(d);
  if (o.id === 'g' || o.id === 'ml') return `${Math.round(d.count)} ${o.forms[0]}`;
  if (o.sizeOf && /^piece/.test(o.id)) { const k = Number.isInteger(d.count) ? d.count : 2; return `${fmtCount(d.count)} ${plural(k, o.forms)} · ${(o.sizeLabel ?? '').toLowerCase()}`; }
  return householdLabel(o, d.count);
};

/** initial — готовые строки (сборка «из того, что есть»): сразу экран проверки; taste — выбранные добавки для памяти вкуса. */
export function QuickEntrySheet({ onClose, onList, initial }: { onClose: () => void; onList?: () => void; initial?: { items: DraftItem[]; taste?: string[]; meal?: MealType; origin?: EntryOrigin } }) {
  const { data, products, product, commit, update } = useStore();
  // 1.28.0: недописанное не теряется — ни при закрытии окна, ни если телефон выгрузил приложение
  const saved = useMemo(() => (!initial && draftAlive(data.quickDraft) ? data.quickDraft : undefined), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [text, setText] = useState(saved?.text ?? '');
  const [draft, setDraft] = useState<DraftItem[] | null>(() => initial?.items.length ? initial.items : (saved?.items?.length ? draftFromStored(saved.items, product, { data }) : null));
  const [meal, setMeal] = useState<MealType>(initial?.meal ?? saved?.meal ?? currentMeal());
  const [restored, setRestored] = useState(!!saved);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const ctx: ResolveCtx = useMemo(() => ({ products: [...products.filter((p) => p.availability !== 'discontinued' || data.fridge.some((f) => f.productId === p.id)), ...cafeProducts()], reference: referenceProducts(), data }), [products, data]);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    const t = setTimeout(() => {
      if (done.current) return;
      const empty = !text.trim() && !draft?.length;
      update((d) => (empty ? (d.quickDraft ? { ...d, quickDraft: undefined } : d) : { ...d, quickDraft: { text, meal, at: new Date().toISOString(), ...(draft ? { items: draftToStored(draft) } : {}) } }));
    }, 400);
    return () => clearTimeout(t);
  }, [text, draft, meal]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearDraft = () => { setText(''); setDraft(null); setRestored(false); update((d) => ({ ...d, quickDraft: undefined })); };
  const [roughly, setRoughly] = useState(false);
  // 1.49.0: на старте — один короткий список «Недавнее» (вместе с твоими блюдами), не больше четырёх строк.
  // Остальные блюда находятся по названию: подсказка под полем.
  const quick = useMemo(() => {
    const dishes = data.dishes ?? [];
    const sig = (items: { productId: string }[]) => items.map((i) => i.productId).sort().join('+');
    const recent = recentMeals(data.diary).map((r) => ({ ...r, dish: dishes.find((x) => sig(x.items) === sig(r.items)) }));
    const rest = dishes.filter((x) => !recent.some((r) => r.dish?.id === x.id)).map((x) => ({ label: x.name, items: x.items, dish: x as SavedDish | undefined }));
    return [...recent.slice(0, rest.length ? 3 : 4), ...rest].slice(0, 4);
  }, [data.diary, data.dishes]);
  // 1.40.0: одно название — сразу подходящие продукты под полем (как раньше в поиске); фраза с количеством — «Дальше»
  const typed = useDeferredValue(text);
  const hints = useMemo(() => (draft ? null : suggest(typed, ctx)), [typed, ctx, draft]);
  const [picked, setPicked] = useState<Product | null>(null);
  // Записано из карточки продукта: черновик больше не нужен, окно закрывается; передумали — текст на месте
  const pickedAt = useRef<number | null>(null);
  const pick = (p: Product) => { inputRef.current?.blur(); pickedAt.current = data.diary.length; setPicked(p); };
  useEffect(() => {
    if (pickedAt.current == null || done.current || data.diary.length <= pickedAt.current) return;
    done.current = true;
    update((d) => ({ ...d, quickDraft: undefined }));
    onClose();
  }, [data.diary.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => { if (!text.trim()) return; setDraft(resolveText(text, ctx)); inputRef.current?.blur(); };
  const fromRecent = (items: { productId: string; grams: number }[]) => {
    setDraft(items.map((i): DraftItem | null => {
      const p = product(i.productId);
      if (!p) return null;
      const base: DraftItem = { key: uid(), raw: p.name, product: null, alternatives: [], opts: [], optId: 'g', count: 0 };
      const d = switchProduct({ ...base, opts: [{ id: 'g', forms: ['г', 'г', 'г'], grams: 1 }], optId: 'g', count: i.grams }, p, ctx);
      return { ...d, alternatives: [] as Product[] };
    }).filter((x): x is DraftItem => !!x));
  };

  return (
    <Sheet title="Что съедено?" onClose={onClose}>
      {draft ? (
        <Review draft={draft} setDraft={setDraft} meal={meal} setMeal={setMeal} ctx={ctx} onBack={() => setDraft(null)} onDone={(d, items, intent) => {
          done.current = true;
          const msg = intent.name?.trim() ? `Записала и запомнила «${intent.name.trim()}»` : intent.updateDish ? 'Записала и обновила блюдо' : items.length > 1 ? `Записала ${items.length} ${plural(items.length, ['продукт', 'продукта', 'продуктов'])}` : 'Записала';
          commit((s) => ({ ...record(s, d, items, meal, product, todayISO(), { ...intent, ...(initial?.taste?.length ? { taste: initial.taste } : {}), ...(initial?.origin ? { origin: initial.origin } : {}) }), quickDraft: undefined }), msg, `quick:${meal}:${items.map((i) => `${i.product?.id ?? i.raw}x${itemGrams(i)}`).join(',')}`);
          onClose();
        }} />
      ) : (
        <div className="stack">
          {restored && text.trim() && (
            <div className="row small muted" style={{ gap: 8, alignItems: 'center' }} data-testid="quick-restored">
              <span className="grow">Вернула недописанное</span>
              <button className="link-btn" onClick={clearDraft}>Очистить</button>
            </div>
          )}
          <label className="field">
            <textarea ref={inputRef} className="input" data-testid="quick-text" rows={hints ? 1 : 2} aria-label="Что съедено: что и сколько" autoComplete="off" autoCorrect="on" enterKeyHint="go" value={text}
              placeholder="Например: 2 хурмы, творог с ложкой мёда"
              onChange={(e) => { pickedAt.current = null; setText(e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); next(); } }} />
          </label>
          {hints && <Suggestions s={hints} onProduct={pick} onDish={(x) => setDraft(expandDish(x, product, { data }))} />}
          {/* Нажатие не снимает фокус с поля до разбора: иначе клавиатура закрывается, окно меняет высоту и касание «теряется».
              Пустое поле — кнопки нет; есть подсказки — главное касание по продукту, «Дальше» второстепенная */}
          {!!text.trim() && <button className={`btn block${hints ? ' secondary' : ''}`} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={next}>Дальше</button>}
          {!text.trim() && quick.length > 0 && (
            <>
              <div className="small muted">Недавнее</div>
              <div className="card" style={{ padding: 0 }} data-testid="quick-recent">
                {quick.map((r) => (
                  <button key={r.dish?.id ?? r.label} className="quick-row qs-row" onClick={() => (r.dish ? setDraft(expandDish(r.dish, product, { data })) : fromRecent(r.items))}>
                    <span className="grow">{r.dish?.name ?? r.label}</span>
                    <Icon name="chevron" />
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="row wrap" style={{ gap: '4px 20px' }}>
            {onList && <button className="link-btn" onClick={onList}>Выбрать из списка</button>}
            {!text.trim() && <button className="link-btn" aria-expanded={roughly} onClick={() => setRoughly(!roughly)}>Не помню точно</button>}
          </div>
          {!text.trim() && roughly && <div className="stack" style={{ gap: 6 }} data-testid="quick-roughly">
            <span className="small muted">Запишу примерно. Какой был приём пищи?</span>
            <div className="chips wrap">
            {([['Лёгкий', 0.7], ['Обычный', 1], ['Плотный', 1.4]] as const).map(([l, k]) => (
              <button key={l} className="chip" onClick={() => {
                const m = currentMeal();
                done.current = true;
                commit((d) => quickEstimate({ ...d, quickDraft: undefined }, m, Math.round(d.profile!.calorieTarget * MEAL_SHARE[m] * k), `${l} ${MEAL_LABEL[m].toLowerCase()} (примерно)`), 'Записала примерно');
                onClose();
              }}>{l}</button>
            ))}
            </div>
          </div>}
        </div>
      )}
      {picked && <ProductSheet p={picked} mode="eat" onClose={() => setPicked(null)} />}
    </Sheet>
  );
}

/** Подсказки под полем: твои блюда, затем продукты. Касание открывает обычную карточку с выбором порции — ничего не записывается само. */
function Suggestions({ s, onProduct, onDish }: { s: { dishes: SavedDish[]; products: Product[] }; onProduct: (p: Product) => void; onDish: (d: SavedDish) => void }) {
  const keep = (e: { preventDefault: () => void }) => e.preventDefault();
  const where = (p: Product) => (p.store === 'reference' ? 'справочник' : p.store === 'user' ? 'мой продукт' : p.venue ? (p.manufacturer ?? storeName(p.store)) : storeName(p.store));
  const per = (p: Product) => {
    if (p.store === 'reference') return p.piece ? `1 ${p.piece.unit} ≈ ${Math.round(nutrientsFor(p, p.piece.grams).kcal)} ккал` : `${Math.round(p.per100.kcal ?? 0)} ккал/100 г`;
    return `${p.packageWeight} ${p.unit === 'ml' ? 'мл' : 'г'} · ${Math.round(nutrientsFor(p, p.packageWeight).kcal)} ккал`;
  };
  return (
    <div className="card quick-suggest" style={{ padding: 0 }} data-testid="quick-suggest" role="list" aria-label="Подходящие продукты">
      {s.dishes.map((d) => (
        <button key={d.id} role="listitem" className="quick-row qs-row" onPointerDown={keep} onMouseDown={keep} onClick={() => onDish(d)} data-testid="suggest-dish">
          <span className="grow" style={{ minWidth: 0 }}><span className="q-name">{d.name}</span><span className="q-meta">твоё блюдо · {d.items.length} {plural(d.items.length, ['продукт', 'продукта', 'продуктов'])}</span></span>
          <Icon name="chevron" />
        </button>
      ))}
      {s.products.map((p) => (
        <button key={p.id} role="listitem" className="quick-row qs-row" onPointerDown={keep} onMouseDown={keep} onClick={() => onProduct(p)} data-testid="suggest-product">
          <span className="grow" style={{ minWidth: 0 }}><span className="q-name">{rowName(p)}</span><span className="q-meta">{where(p)} · {per(p)}</span></span>
          <Icon name="chevron" />
        </button>
      ))}
    </div>
  );
}

/** Записать черновик: найденное — как обычно (со списанием из холодильника), ненайденное — с неизвестной калорийностью.
 *  Заодно запоминается подтверждённое: «как называю» → продукт и порция этого продукта (мера и сколько). */
/** Что сделать с твоими блюдами при записи: дать название, сохранить правку в блюдо, не предлагать название. */
export interface DishIntent { /** 1.44.0: откуда выбор (по умолчанию: свой; строки из сохранённого блюда — saved) */ origin?: EntryOrigin; name?: string; updateDish?: string; decline?: boolean; fraction?: number; keep?: { name: string }; taste?: string[] }

export function record(d: AppData, all: DraftItem[], items: DraftItem[], meal: MealType, find: (id: string) => Product | undefined, today = todayISO(), dish: DishIntent = {}): AppData {
  void all;
  const known = items.filter((i) => i.product && itemGrams(i) > 0).map((i) => ({ productId: i.product!.id, grams: itemGrams(i) }));
  const local = new Map(items.filter((i) => i.product).map((i) => [i.product!.id, i.product!]));
  const look = (id: string) => find(id) ?? local.get(id);
  // Приготовлено больше, съедена доля: ингредиенты — целиком из холодильника, в дневник — доля, остаток — по подтверждению
  const part = dish.fraction != null && dish.fraction < 1;
  const origin: EntryOrigin = dish.origin ?? (items.length > 0 && items.every((i) => i.dish) ? 'saved' : 'independent');
  let next = part ? prepareDish(d, known, meal, look, today, { fraction: dish.fraction!, keep: dish.keep }) : logCombo(d, known, meal, look, today, origin === 'recommended' ? 'accepted' : 'independent', origin);
  const unknown: DiaryEntry[] = items.filter((i) => !i.product).map((i) => ({
    id: uid(), date: today, time: nowTime(), meal, productId: null, name: i.missing ?? i.raw, grams: null,
    nutrients: { kcal: 0, kcalUnknown: true, protein: 0, proteinUnknown: true, fat: null, carbs: null, fiber: null },
    approximate: true, source: 'estimate',
  }));
  if (unknown.length) next = { ...next, diary: [...next.diary, ...unknown] };
  const quickMap = { ...(next.quickMap ?? {}) };
  const portionPrefs = { ...(next.portionPrefs ?? {}) };
  // Запоминание выключено в «Памяти»: записываем, но новых слов и порций не учим
  const learn = d.settings.memoryLearning !== false;
  for (const i of items) {
    if (!learn) break;
    // Строки из твоего блюда — порции блюда, а не новый выбор порции продукта
    if (!i.product || i.dish || part) continue;
    const q = norm(i.query ?? '');
    if (q) quickMap[q] = i.product.id;
    if (i.optId !== 'g' && i.optId !== 'ml' && i.optId !== 'pack') portionPrefs[i.product.id] = { optId: i.optId, count: i.count };
  }
  next = { ...next, quickMap, portionPrefs };
  const parts = dishItemsOf(items);
  if (dish.name?.trim()) next = saveDish(next, dish.name, parts);
  else if (dish.updateDish) next = updateDishItems(next, dish.updateDish, parts);
  // Добавки, которые человек сам выбрал к сборке: вкус в контексте («к салату с курицей — горчица с маслом»)
  if (dish.taste?.length && learn) {
    const tp = { ...(next.tastePairs ?? {}) };
    for (const k of dish.taste) tp[k] = { n: (tp[k]?.n ?? 0) + 1, at: today };
    next = { ...next, tastePairs: tp };
  }
  if (dish.decline) next = declineName(next, items.filter((i) => i.product).map((i) => i.product!.id));
  return tagOrigin(d, next, origin);
}

function Review({ draft, setDraft, meal, setMeal, ctx, onBack, onDone }: {
  draft: DraftItem[]; setDraft: (d: DraftItem[]) => void; meal: MealType; setMeal: (m: MealType) => void; ctx: ResolveCtx;
  onBack: () => void; onDone: (all: DraftItem[], items: DraftItem[], dish: DishIntent) => void;
}) {
  const { update, data } = useStore();
  // Твоё блюдо: правка — только для этой записи; сохранить её в блюдо — явной галочкой
  const fromDish = (data.dishes ?? []).find((x) => draft.some((i) => i.dish === x.id));
  const dishRows = fromDish ? draft.filter((i) => i.dish === fromDish.id) : [];
  const changed = !!fromDish && (draft.length !== dishRows.length || !sameAsDish(fromDish, dishRows));
  const [keep, setKeep] = useState(false);
  // Дать название: само предлагается, если похожее уже записывалось в другой день; иначе — тихая ссылка
  const products = draft.filter((i) => i.product).length;
  const offer = useMemo(() => shouldOfferName(data, draft, todayISO()), [draft.map((i) => i.product?.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const [naming, setNaming] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  // Съедено не всё приготовленное: по ссылке, не для каждой еды
  const [share, setShare] = useState<number | null>(null);
  const [shareG, setShareG] = useState('');
  const [keepLeft, setKeepLeft] = useState(true);
  const [leftName, setLeftName] = useState('');
  // Одна строка раскрыта для правки; остальные — компактные: название, порция, ккал, «Изменить»
  const [open, setOpen] = useState<string | null>(null);
  const [own, setOwn] = useState<string | null>(null);
  // Редкое (назвать блюдо, съедена часть) — за одной ссылкой
  const [extras, setExtras] = useState(false);
  const [more, setMore] = useState('');
  const set = (k: string, f: (d: DraftItem) => DraftItem | null) => setDraft(draft.map((d) => (d.key === k ? f(d) : d)).filter((d): d is DraftItem => !!d));
  const total = draft.reduce((s, d) => s + (d.product ? nutrientsFor(d.product, itemGrams(d)).kcal : 0), 0);
  const dishGrams = draft.reduce((s, d) => s + (d.product ? itemGrams(d) : 0), 0);
  const unknown = draft.filter((d) => !d.product);
  const addMore = () => { if (!more.trim()) return; setDraft([...draft, ...resolveText(more, ctx)]); setMore(''); };
  return (
    <div className="stack">
      {draft.length === 0 && <p className="empty">Ничего не осталось. Вернись и напиши заново.</p>}
      <div className="card" style={{ padding: 0 }}>
        {draft.map((d, idx) => (
          <div key={d.key} className="quick-item" data-testid="quick-item" style={{ borderTop: idx ? '1px solid var(--wf-divider)' : 0 }}>
            {/* 1.49.0: строка целиком — кнопка правки; «Какой?», порция, замена и «Убрать» — внутри, по касанию */}
            <button className="quick-row qi-row" aria-expanded={open === d.key} aria-label={`Изменить: ${d.product ? `${rowName(d.product)}, ${amountText(d)}` : (d.missing ?? d.raw)}`} onClick={() => setOpen(open === d.key ? null : d.key)}>
              <span className="grow" style={{ minWidth: 0 }}>
                <span className="q-name">{d.product ? rowName(d.product) : (d.missing ?? d.raw)}</span>
                <span className="q-meta">{d.product
                  ? `${amountText(d)} · ≈ ${Math.round(nutrientsFor(d.product, itemGrams(d)).kcal)} ккал${d.product.store === 'reference' ? '' : d.product.venue && d.product.manufacturer ? ` · ${d.product.manufacturer}` : ''}`
                  : 'не нашлось · запишу без калорий'}</span>
                {d.approx && d.product && <span className="q-meta" style={{ color: 'var(--wf-warn, inherit)' }}>Проверь: «{d.raw}» нашлось не точно</span>}
                {d.choose && d.choose.length > 1 && open !== d.key && <span className="q-meta one" data-testid="quick-others">Есть ещё: {d.choose.filter((c) => c.id !== d.product?.id).map((c) => chooseLabel(c, d.choose!)).join(', ')}</span>}
              </span>
              <Icon name="chevron" />
            </button>
            {open === d.key && d.choose && d.choose.length > 1 && (
              <div className="chips wrap" style={{ padding: '0 12px 10px' }} role="group" aria-label="Уточни">
                <span className="small muted" style={{ alignSelf: 'center' }}>Какой?</span>
                {d.choose.map((c) => (
                  <button key={c.id} className="chip" aria-pressed={c.id === d.product?.id} onClick={() => set(d.key, (x) => ({ ...switchProduct(x, c, ctx), choose: x.choose }))}>{chooseLabel(c, d.choose!)}</button>
                ))}
              </div>
            )}
            {open === d.key && (
              <Editor d={d} ctx={ctx} set={(f) => set(d.key, f)} onOwn={() => setOwn(d.key)} onPackCount={(n) => {
                if (!d.product) return;
                const pid = d.product.id;
                update((s) => ({ ...s, packCounts: { ...(s.packCounts ?? {}), [pid]: n } }));
                const c2 = { ...ctx, data: { ...ctx.data, packCounts: { ...(ctx.data.packCounts ?? {}), [pid]: n } } };
                set(d.key, (x) => { const y = switchProduct(x, x.product!, c2); return { ...y, optId: 'slice', count: x.optId.startsWith('slice') ? x.count : 1 }; });
              }} />
            )}
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <input className="input" style={{ flex: 1 }} autoComplete="off" aria-label="Добавить ещё" placeholder="Добавить ещё" value={more}
          onChange={(e) => setMore(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMore(); } }} />
        {!!more.trim() && <button className="btn secondary" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={addMore}>Добавить</button>}
      </div>
      {fromDish && (
        <div className="small muted" data-testid="dish-note">
          {changed ? <label className="row" style={{ gap: 8, alignItems: 'center' }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} data-testid="dish-keep" />
            <span>Сохранить изменения в «{fromDish.name}»</span></label>
            : <>«{fromDish.name}»: правка здесь меняет только эту запись</>}
        </div>
      )}
      {!fromDish && products >= 2 && !declined && (naming !== null || offer ? (
        <div className="card stack" style={{ gap: 8 }} data-testid="dish-name">
          {offer && naming === null && <p className="small" style={{ margin: 0 }}>Хочешь дать этому блюду название? В следующий раз достаточно будет написать только его.</p>}
          <input className="input" autoComplete="off" aria-label="Название блюда" placeholder="Например: Мой бутерброд" maxLength={60} value={naming ?? ''} onChange={(e) => setNaming(e.target.value)} />
          <div className="row" style={{ gap: 12 }}>
            <span className="tiny muted grow">Запомню при записи. Порции можно будет поменять в любой раз.</span>
            <button className="link-btn" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => { setNaming(null); if (offer) setDeclined(true); }}>{offer ? 'Не надо' : 'Отмена'}</button>
          </div>
        </div>
      ) : extras && (
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setNaming('')} data-testid="dish-name-link">Дать название этому блюду</button>
      ))}
      {products >= 2 && (share == null ? extras && (
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setShare(0.5)} data-testid="share-link">Приготовлено больше — съедено не всё</button>
      ) : (
        <div className="card stack" style={{ gap: 8 }} data-testid="share">
          <div className="row" style={{ alignItems: 'center', gap: 8 }}>
            <span className="small grow">Сколько съедено от всего блюда</span>
            <button className="link-btn" onClick={() => { setShare(null); setShareG(''); }}>Всё съедено</button>
          </div>
          <div className="segmented" role="group" aria-label="Съедено">
            {FRACTIONS.map(([v, l]) => <button key={v} aria-pressed={share === v} onClick={() => { setShare(v); setShareG(''); }}>{l}</button>)}
          </div>
          {dishGrams > 0 && (
            <label className="row small" style={{ gap: 8, alignItems: 'center' }}>
              <span className="grow">Или сколько граммов съедено</span>
              <input className="input" style={{ width: 90 }} inputMode="numeric" autoComplete="off" aria-label="Съедено граммов" data-testid="share-grams" placeholder="г" value={shareG}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^0-9]/g, '').slice(0, 5);
                  setShareG(raw);
                  const g = Number(raw);
                  if (g > 0) setShare(Math.min(1, Math.max(0.05, g / dishGrams)));
                }} />
              <span className="tiny muted">из ≈ {Math.round(dishGrams)} г</span>
            </label>
          )}
          {share < 1 && (
            <>
              <label className="row small" style={{ gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={keepLeft} onChange={(e) => setKeepLeft(e.target.checked)} data-testid="share-keep" />
                <span>Остаток — в холодильник, одним блюдом (≈ {Math.round(dishGrams * (1 - share))} г, 2 дня)</span>
              </label>
              {keepLeft && <input className="input" autoComplete="off" aria-label="Как назвать остаток" placeholder={naming?.trim() || fromDish?.name || 'Например: Салат с курицей'} maxLength={60} value={leftName} onChange={(e) => setLeftName(e.target.value)} />}
              <span className="tiny muted">Ингредиенты всего блюда спишутся из холодильника, в дневник — только съеденное. Доля от неоднородного блюда — примерная.</span>
            </>
          )}
        </div>
      ))}
      {products >= 2 && !extras && (
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setExtras(true)} data-testid="dish-more">{fromDish ? 'Съедено не всё' : 'Назвать блюдо или съедено не всё'}</button>
      )}
      <div className="quick-foot stack">
      <div className="row between" style={{ gap: 12 }}>
      {draft.length > 0 && (
        <p className="small grow" style={{ margin: 0 }} data-testid="quick-total">
          {share != null && share < 1 ? `Съедено ≈ ${Math.round(total * share)} ккал из ≈ ${Math.round(total)} на всё блюдо` : `Итого ≈ ${Math.round(total)} ккал`}{unknown.length ? `, без учёта: ${unknown.map((u) => u.missing ?? u.raw).join(', ')}` : ''}
        </p>
      )}
        <select className="input quick-meal" aria-label="Приём пищи" value={meal} onChange={(e) => setMeal(e.target.value as MealType)}>
          {(Object.keys(MEAL_LABEL) as MealType[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
        </select>
      </div>
      <div className="grid2">
        <button className="btn secondary" onClick={onBack}>Назад</button>
        <button className="btn" data-testid="quick-record" disabled={!draft.length}
          // Поле названия в фокусе: касание не должно сперва убрать клавиатуру (окно меняет высоту, и нажатие теряется)
          onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => onDone(draft, draft, {
          ...(naming?.trim() ? { name: naming } : {}), ...(fromDish && changed && keep ? { updateDish: fromDish.id } : {}), ...(declined ? { decline: true } : {}),
          ...(share != null && share < 1 ? { fraction: share, ...(keepLeft ? { keep: { name: leftName.trim() || naming?.trim() || fromDish?.name || 'Приготовленное блюдо' } } : {}) } : {}),
        })}><Icon name="check" />Записать</button>
      </div>
      </div>
      {own && <AddProductSheet onClose={() => setOwn(null)} onSaved={(p) => { set(own, (x) => switchProduct({ ...x, raw: x.missing ?? x.raw }, p, ctx)); setOwn(null); }} />}
    </div>
  );
}

/** Короткая подпись варианта в «Какой?»: то, чем он отличается от остальных («ржаной», «белый»). */
function chooseLabel(p: Product, all: Product[]): string {
  const name = shortLabel(displayName(p));
  const first = (x: Product) => shortLabel(displayName(x)).split(' ')[0].toLowerCase();
  const common = all.every((x) => first(x) === first(p));
  const rest = common ? name.split(' ').slice(1).join(' ') : name;
  return rest || name;
}

/** Правка одной строки: картинки порции, количество, мера, граммы, другой продукт, убрать. */
function Editor({ d, ctx, set, onOwn, onPackCount }: { d: DraftItem; ctx: ResolveCtx; set: (f: (d: DraftItem) => DraftItem | null) => void; onOwn: () => void; onPackCount: (n: number) => void }) {
  const [pick, setPick] = useState(!d.product);
  const [packN, setPackN] = useState('');
  const p = d.product;
  const o = itemOpt(d);
  const gram = o.id === 'g' || o.id === 'ml';
  const step = gram ? (d.count >= 200 ? 50 : 10) : 0.5;
  const base = o.sizeOf ?? o.id;
  const order = ['Маленький', 'Тонкий', 'Без горки', 'Средний', 'Обычный', 'Толстый', 'С горкой', 'Крупный', 'Большой', 'Щедрый'];
  const sizes = d.opts.filter((x) => x.sizeOf === base || (x.id === base && d.opts.some((y) => y.sizeOf === base)))
    .sort((a, b) => order.indexOf(a.sizeLabel ?? 'Обычный') - order.indexOf(b.sizeLabel ?? 'Обычный'));
  // Ложки: картинками сравниваем ч. л. и ст. л. (и с горкой), орехи — несколько / половина горсти / горсть
  const spoonOpts = d.opts.filter((x) => /^(tsp|tbsp)(_heaped)?$/.test(x.id)).sort((a, b) => a.grams - b.grams);
  const nutOpts = d.opts.filter((x) => ['few', 'half_handful', 'handful'].includes(x.id)).sort((a, b) => a.grams - b.grams);
  const spoonVis = spoonOpts.length > 1 && /^(tsp|tbsp)/.test(o.id);
  const visual = spoonVis ? spoonOpts : sizes.length > 1 ? sizes : nutOpts.length > 1 && nutOpts.some((x) => x.id === o.id) ? nutOpts : [];
  const visLabel = (x: typeof o) => (!spoonVis && sizes.length > 1 ? x.sizeLabel ?? 'Обычный' : x.id === 'few' ? 'Немного' : x.id === 'half_handful' ? 'Полгорсти' : x.id === 'handful' ? 'Горсть' : `${x.forms[0]}${x.id.endsWith('_heaped') ? ' с горкой' : ''}`);
  const others = d.opts.filter((x) => !x.sizeOf && x.id !== d.optId && x.id !== (o.sizeOf ?? '') && !visual.some((v) => v.id === x.id));
  const convert = (x: typeof o) => set((y) => { const g = itemGrams(y); const isG = x.id === 'g' || x.id === 'ml'; return { ...y, optId: x.id, count: isG ? g : Math.max(0.5, Math.round((g / x.grams) * 2) / 2) }; });
  return (
    <div className="stack" style={{ padding: '0 12px 12px' }}>
      {/* Размер без картинки (напиток кофейни, колбаса ломтиком) — подписями */}
      {p && visual.length > 1 && !visual.every((x) => artFor(p, x.id)) && (
        <div className="segmented" role="group" aria-label="Размер">
          {visual.map((x) => <button key={x.id} aria-pressed={x.id === d.optId} onClick={() => set((y) => ({ ...y, optId: x.id }))}>{visLabel(x)}{x.grams ? ` · ${x.grams} ${p.unit === 'ml' ? 'мл' : 'г'}` : ''}</button>)}
        </div>
      )}
      {p && visual.length > 1 && visual.every((x) => artFor(p, x.id)) && (
        <VisualChoice p={p} opts={visual.map((x) => ({ id: x.id, label: visLabel(x), grams: x.grams }))} value={d.optId} unit={p.unit === 'ml' ? 'мл' : 'г'}
          onPick={(id) => set((y) => (sizes.length > 1 || spoonVis ? { ...y, optId: id } : { ...y, optId: id, count: y.optId === id ? y.count : 1 }))} />
      )}
      {p && (
        <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
          {gram ? (
            <label className="row" style={{ gap: 6, alignItems: 'center' }}>
              <input className="input" style={{ width: 90 }} inputMode="numeric" aria-label="Сколько" value={String(Math.round(d.count))} onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, '')); set((x) => ({ ...x, count: v })); }} />
              <span>{o.forms[0]}</span>
            </label>
          ) : (
            <div className="qty" aria-label="Количество">
              <button aria-label="Меньше" onClick={() => set((x) => ({ ...x, count: Math.max(step, x.count - step) }))}>−</button>
              <span>{amountText(d)}</span>
              <button aria-label="Больше" onClick={() => set((x) => ({ ...x, count: x.count + step }))}>+</button>
            </div>
          )}
          <span className="small muted">≈ {itemGrams(d)} {p.unit === 'ml' ? 'мл' : 'г'}</span>
        </div>
      )}
      {p && others.length > 0 && (
        <div className="chips wrap">
          {others.map((x) => <button key={x.id} className="chip" onClick={() => convert(x)}>{x.id === 'g' || x.id === 'ml' ? 'Граммами' : x.id === 'pack' ? 'Долей упаковки' : x.forms[0].replace(/ \(.*\)$/, '').replace(/^./, (c) => c.toUpperCase())}</button>)}
        </div>
      )}
      {p && needsPackCount(p, ctx) && (
        <div className="row wrap small" style={{ gap: 6, alignItems: 'center' }} data-testid="pack-count">
          <span>Сколько ломтиков в упаковке? Спрошу один раз:</span>
          <input className="input" style={{ width: 70 }} inputMode="numeric" aria-label="Ломтиков в упаковке" value={packN} onChange={(e) => setPackN(e.target.value.replace(/\D/g, ''))} />
          <button className="btn small secondary" disabled={!(Number(packN) > 0)} onClick={() => onPackCount(Number(packN))}>Запомнить</button>
        </div>
      )}
      <div className="row wrap" style={{ gap: 14 }}>
        <button className="link-btn" onClick={() => setPick(!pick)}>{p ? 'Другой продукт' : 'Найти'}</button>
        {!p && <button className="link-btn" onClick={onOwn}>Свой продукт с упаковки</button>}
        <button className="link-btn" onClick={() => set(() => null)}>Убрать</button>
      </div>
      {pick && <Picker item={d} ctx={ctx} onPick={(np) => { set((x) => ({ ...switchProduct(x, np, ctx), choose: undefined })); setPick(false); }} />}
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
