import { buy } from '../app/actions';
import { useStore } from '../app/store';
import { todayISO } from '../domain/dates';
import { shoppingList } from '../recommend/planner';

/** Список покупок: рацион + то, что добавлено из рекомендаций, минус то, что уже есть дома. */
export function useShoppingList() {
  const { data, ctx } = useStore();
  const today = todayISO();
  const extra = { date: '', meals: [{ meal: 'snack' as const, items: data.shoppingExtra }] };
  const plan = data.plan;
  return plan
    ? shoppingList([...data.userProducts, ...ctx().products], { ...plan, days: [...plan.days, extra] }, data.fridge, today)
    : shoppingList([...data.userProducts, ...ctx().products], { createdAt: '', days: [extra] }, data.fridge, today);
}

export function ShoppingList() {
  const { data, update, product, toast } = useStore();
  const list = useShoppingList();
  const toBuy = list.filter((l) => l.packs > 0);
  const checkedCount = toBuy.filter((l) => data.shoppingChecked.includes(l.productId)).length;
  return (
    <section className="stack">
      {!toBuy.length && <p className="empty">Список пуст. Составь рацион или нажми «В список покупок» у любого варианта.</p>}
      {toBuy.length > 0 && <p className="small muted" style={{ margin: 0 }}>Отмечай, что уже положил в корзину. В конце нажми «Купил отмеченное» — продукты попадут в холодильник.</p>}
      {toBuy.map((l) => {
        const checked = data.shoppingChecked.includes(l.productId);
        return (
          <label key={l.productId} className="card check" style={{ alignItems: 'flex-start' }}>
            <input autoComplete="off" type="checkbox" checked={checked} onChange={() => update((d) => ({ ...d, shoppingChecked: checked ? d.shoppingChecked.filter((x) => x !== l.productId) : [...d.shoppingChecked, l.productId] }))} />
            <span className="grow" style={{ opacity: checked ? 0.6 : 1 }}>
              <span style={{ textDecoration: checked ? 'line-through' : undefined }}>{l.name.split(',')[0]}</span><br />
              <span className="small muted">{l.packs} уп.{l.haveGrams > 0 ? ` · дома есть ${Math.round(l.haveGrams)} г` : ''}{l.price ? ` · ≈ ${l.price * l.packs} ₽` : ''}</span>
            </span>
          </label>
        );
      })}
      {toBuy.length > 0 && (
        <div className="grid2">
          <button className="btn" disabled={!checkedCount} onClick={() => {
            update((d) => {
              let nd = d;
              for (const l of toBuy) if (d.shoppingChecked.includes(l.productId)) nd = buy(nd, product(l.productId)!, l.packs);
              return { ...nd, shoppingChecked: [], shoppingExtra: nd.shoppingExtra.filter((x) => !d.shoppingChecked.includes(x.productId)) };
            });
            toast('Отмеченные покупки — в холодильнике');
          }}>Купил отмеченное{checkedCount ? ` (${checkedCount})` : ''}</button>
          {!data.plan && <button className="btn ghost" onClick={() => update((d) => ({ ...d, shoppingExtra: [], shoppingChecked: [] }))}>Очистить список</button>}
        </div>
      )}
      {toBuy.some((l) => l.price == null) && <p className="tiny muted">Цены указаны только там, где они известны по карточке товара на дату проверки.</p>}
    </section>
  );
}
