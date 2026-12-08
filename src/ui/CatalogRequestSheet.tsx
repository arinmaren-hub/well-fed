import { useState } from 'react';
import { useStore } from '../app/store';
import { buildCatalogRequest, frequentProducts } from '../domain/catalogRequest';
import { Sheet } from './Sheet';

export function CatalogRequestSheet({ initial = '', onClose }: { initial?: string; onClose: () => void }) {
  const { data, product, toast } = useStore();
  const [wishes, setWishes] = useState(initial);
  const [includeFrequent, setIncludeFrequent] = useState(true);
  const [includeOwn, setIncludeOwn] = useState(true);
  const frequent = frequentProducts(data, product);
  const own = data.userProducts;
  const text = buildCatalogRequest({ wishes, frequent, own, includeFrequent, includeOwn });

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
        <p className="small muted" style={{ margin: 0 }}>Соберу сообщение, которое можно отправить через Telegram, WhatsApp или почту. Вес, цели и история питания в него не попадают — только названия продуктов.</p>
        <label className="field">Каких блюд не хватает (по одному в строке, можно ссылку с av.ru)
          <textarea className="input" rows={4} value={wishes} onChange={(e) => setWishes(e.target.value)} placeholder={'Тефтели с пюре\nhttps://av.ru/i/…'} />
        </label>
        <label className="check"><input type="checkbox" checked={includeOwn} onChange={(e) => setIncludeOwn(e.target.checked)} />Мои продукты ({own.length})</label>
        <label className="check"><input type="checkbox" checked={includeFrequent} onChange={(e) => setIncludeFrequent(e.target.checked)} />Что беру чаще всего ({frequent.length})</label>
        <details><summary>Посмотреть текст</summary><pre className="tip tiny" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{text}</pre></details>
        <button className="btn block" onClick={send}>Отправить</button>
      </div>
    </Sheet>
  );
}
