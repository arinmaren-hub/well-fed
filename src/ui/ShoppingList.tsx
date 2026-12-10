import { buyNatural } from '../app/actions';
import { useStore } from '../app/store';
import { todayISO } from '../domain/dates';
import { shoppingList, type ShoppingLine } from '../recommend/planner';
import { removedSet, removeFromShopping, shoppingSummary } from '../domain/shopping';
import type { AppData } from '../domain/types';
import { SwipeRow } from './SwipeRow';
import { Hint } from './Hint';
import { markHint } from '../domain/personal';

/** Весь список по рациону и добавленному, без учёта того, что человек убрал. */
function useFullShoppingList() {
  const { data, ctx } = useStore();
  const today = todayISO();
  const extra = { date: '', meals: [{ meal: 'snack' as const, items: data.shoppingExtra }] };
  const plan = data.plan;
  return plan
    ? shoppingList([...data.userProducts, ...ctx().products], { ...plan, days: [...plan.days, extra] }, data.fridge, today)
    : shoppingList([...data.userProducts, ...ctx().products], { createdAt: '', days: [extra] }, data.fridge, today);
}

/** Список покупок: рацион + то, что добавлено из рекомендаций, минус то, что уже есть дома и что убрано вручную. */
export function useShoppingList() {
  const { data } = useStore();
  const full = useFullShoppingList();
  const removed = removedSet(data);
  return removed.size ? full.filter((l) => !removed.has(l.productId)) : full;
}

/** Продукты рациона, которые убраны из покупок и которых дома не хватает: в рационе они помечаются «нет». */
export function useMissingFromPlan(): Set<string> {
  const { data } = useStore();
  const full = useFullShoppingList();
  const removed = removedSet(data);
  return new Set(full.filter((l) => l.packs > 0 && removed.has(l.productId)).map((l) => l.productId));
}

export function ShoppingList() {
  const { data, update, product, toast } = useStore();
  const list = useShoppingList();
  const toBuy = list.filter((l) => l.packs > 0);
  const checkedCount = toBuy.filter((l) => data.shoppingChecked.includes(l.productId)).length;
  const sum = shoppingSummary(toBuy, data.shoppingChecked);
  const remove = (l: ShoppingLine) => {
    let undo: ((d: AppData) => AppData) | null = null;
    update((d) => { const r = removeFromShopping(d, l.productId); undo = r.undo; return markHint(r.next, 'swipe'); });
    toast('Убрала из списка', () => { if (undo) update(undo); }, 'Вернуть');
  };
  return (
    <section className="stack">
      {!toBuy.length && <p className="empty">Список пуст. Составь рацион или нажми «В список покупок» у любого варианта.</p>}
      {toBuy.length > 0 && <p className="small muted" style={{ margin: 0 }}>Отмечай, что уже в корзине. В конце нажми «Отмеченное куплено», и продукты попадут в холодильник.</p>}
      {toBuy.length > 0 && <Hint id="swipe" />}
      {toBuy.length > 0 && (
        <p className="small" style={{ margin: 0 }} aria-live="polite" data-testid="shopping-summary">
          {sum.left ? `Осталось взять: ${sum.left} из ${sum.total}` : 'Всё отмечено'}
          {sum.cost > 0 ? ` · всего ≈ ${sum.cost.toLocaleString('ru-RU')} ₽${sum.unpriced ? ` (без цены: ${sum.unpriced} поз.)` : ''}` : ''}
        </p>
      )}
      {toBuy.map((l) => {
        const checked = data.shoppingChecked.includes(l.productId);
        return (
          <SwipeRow key={l.productId} actionLabel={`Убрать «${l.name}» из списка`} onRemove={() => remove(l)}>
          <label className="card check" style={{ alignItems: 'flex-start' }}>
            <input autoComplete="off" type="checkbox" checked={checked} onChange={() => update((d) => ({ ...d, shoppingChecked: checked ? d.shoppingChecked.filter((x) => x !== l.productId) : [...d.shoppingChecked, l.productId] }))} />
            <span className="grow" style={{ opacity: checked ? 0.6 : 1 }}>
              <span style={{ textDecoration: checked ? 'line-through' : undefined }}>{l.name}</span><br />
              <span className="small muted">{l.natural ?? `${l.packs} уп.`}{l.haveGrams > 0 ? ` · дома есть ${Math.round(l.haveGrams)} г` : ''}{l.price ? ` · ≈ ${l.price * l.packs} ₽` : ''}</span>
            </span>
          </label>
          </SwipeRow>
        );
      })}
      {toBuy.length > 0 && (
        <div className="grid2">
          <button className="btn" disabled={!checkedCount} onClick={() => {
            update((d) => {
              let nd = d;
              for (const l of toBuy) if (d.shoppingChecked.includes(l.productId)) nd = buyNatural(nd, product(l.productId)!, Math.max(1, l.neededGrams - l.haveGrams), l.packs);
              return { ...nd, shoppingChecked: [], shoppingExtra: nd.shoppingExtra.filter((x) => !d.shoppingChecked.includes(x.productId)) };
            });
            toast('Отмеченные покупки в холодильнике');
          }}>Отмеченное куплено{checkedCount ? ` (${checkedCount})` : ''}</button>
          {!data.plan && <button className="btn ghost" onClick={() => update((d) => ({ ...d, shoppingExtra: [], shoppingChecked: [] }))}>Очистить список</button>}
        </div>
      )}
      {toBuy.some((l) => l.price == null) && <p className="tiny muted">Цены указаны только там, где они известны по карточке товара на дату проверки.</p>}
    </section>
  );
}
