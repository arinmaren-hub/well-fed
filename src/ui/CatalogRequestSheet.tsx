import { useState } from 'react';
import { useStore } from '../app/store';
import { buildCatalogRequest, frequentProducts } from '../domain/catalogRequest';
import { Sheet } from './Sheet';

export function CatalogRequestSheet({ initial = '', onClose }: { initial?: string; onClose: () => void }) {
  const { data, product, toast } = useStore();
  const [wishes, setWishes] = useState(initial);
  const frequent = frequentProducts(data, product);
  const own = data.userProducts;
  const text = buildCatalogRequest({ wishes, frequent, own, includeFrequent: true, includeOwn: true });

  const send = async () => {
    try {
      if (navigator.share) { await navigator.share({ title: 'Well Fed: пополнить каталог', text }); return; }
    } catch (e) { if ((e as Error).name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Текст скопирован — вставь его в сообщение'); }
    catch { toast('Не удалось скопировать — выдели текст вручную'); }
  };

  return (
    <Sheet title="Попросить добавить товары" onClose={onClose}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>Напиши, каких блюд не хватает, и нажми «Отправить» — откроется Telegram, WhatsApp или почта. К списку я сам добавлю твои собственные продукты и то, что ты берёшь чаще всего. Вес, цели и дневник в сообщение не попадают.</p>
        <label className="field">Каких блюд не хватает (по одному в строке, можно ссылку с av.ru)
          <textarea className="input" rows={4} name="wf-dishes" autoComplete="off" autoCorrect="on" inputMode="text" enterKeyHint="enter" value={wishes} onChange={(e) => setWishes(e.target.value)} placeholder={'Тефтели с пюре\nhttps://av.ru/i/…'} />
        </label>
        <button className="btn block" disabled={!wishes.trim() && !frequent.length && !own.length} onClick={send}>Отправить</button>
      </div>
    </Sheet>
  );
}
