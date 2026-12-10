import { useMemo, useRef, useState } from 'react';
import { useStore } from '../app/store';
import { bundledBarcodes } from '../data/barcodes';
import { applyCsvImport, findConflicts, mappingsToCsv, readCsvImport, removeMapping, restoreMapping, SOURCE_LABEL, type CsvImport } from '../domain/barcodes';
import { todayISO } from '../domain/dates';
import { unitLabel } from '../domain/nutrition';
import { shortName } from './common';
import { BarcodeSheet } from './BarcodeSheet';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

/** Настройки → «Штрихкоды»: связи на устройстве, правка и отмена, CSV для общего проверенного списка. */
export function BarcodeSettings() {
  const { data, product, commit, toast } = useStore();
  const list = data.barcodes ?? [];
  const live = list.filter((m) => !m.removedAt);
  const removed = list.filter((m) => m.removedAt && m.packageWeight > 0);
  const index = bundledBarcodes(product);
  const conflicts = useMemo(() => findConflicts([...live, ...index.bundled]).filter((c) => !list.some((m) => m.code === c.code && !m.removedAt && m.source !== 'candidate')), [live, index.bundled, list]);
  const [check, setCheck] = useState<string | null>(null);
  const [pending, setPending] = useState<CsvImport | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const name = (id: string) => { const p = product(id); return p ? shortName(p) : `${id} (нет в каталоге)`; };

  const exportCsv = () => {
    const blob = new Blob(['﻿' + mappingsToCsv(live, product)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `well-fed-barcodes-${todayISO()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast('Файл слишком большой для списка штрихкодов'); return; }
    setPending(readCsvImport(await f.text(), data.barcodes, product, new Date().toISOString()));
  };

  return (
    <details className="card"><summary>Штрихкоды ({live.length})</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <p className="small muted" style={{ margin: 0 }}>Какой код к какому товару относится. Подтверждённое здесь работает без интернета и попадает в резервную копию.
          В приложении уже есть: данные магазина {index.bundled.filter((m) => m.source === 'retailer').length}, общий проверенный список {index.bundled.filter((m) => m.source === 'confirmed').length}.</p>
        <button className="btn secondary" onClick={() => setCheck('')}>Проверить код</button>
        {live.map((m) => (
          <div key={`${m.code}|${m.productId}`} className="row between" style={{ gap: 8 }}>
            <span className="grow"><span className="small muted">{m.code} · {SOURCE_LABEL[m.source]}</span><br />{name(m.productId)}, {m.packageWeight} {(() => { const p = product(m.productId); return p ? unitLabel(p) : 'г'; })()}</span>
            <button className="icon-btn" aria-label={`Изменить товар для кода ${m.code}`} onClick={() => setCheck(m.code)}><Icon name="edit" /></button>
            <button className="icon-btn" aria-label={`Убрать код ${m.code}`} onClick={() => commit((d) => removeMapping(d, m.code, m.productId, new Date().toISOString()), 'Код отвязан от товара')}><Icon name="trash" /></button>
          </div>
        ))}
        {removed.length > 0 && (
          <details><summary className="small">Отменённые ({removed.length})</summary>
            {removed.map((m) => (
              <div key={`${m.code}|${m.productId}`} className="row between small" style={{ gap: 8 }}>
                <span className="grow muted">{m.code} · {name(m.productId)}</span>
                <button className="btn ghost small" onClick={() => commit((d) => restoreMapping(d, m.code, m.productId, new Date().toISOString()), 'Связь возвращена')}>Вернуть</button>
              </div>
            ))}
          </details>
        )}
        {conflicts.length > 0 && <p className="note" style={{ margin: 0 }}>В файлах приложения у {conflicts.length} кодов разные товары. Такие коды не срабатывают сами: при вводе предлагаю выбрать товар.</p>}
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn ghost" onClick={exportCsv} disabled={!live.length}><Icon name="download" />Выгрузить CSV</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Icon name="upload" />Загрузить CSV</button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>
      {check !== null && <BarcodeSheet initialCode={check} onClose={() => setCheck(null)} />}
      {pending && (
        <Sheet title="Загрузка штрихкодов" onClose={() => setPending(null)} footer={
          <div className="row" style={{ gap: 8 }}>
            <button className="btn grow" disabled={!pending.accept.length} onClick={() => { const imp = pending; commit((d) => applyCsvImport(d, imp), `Добавлено кодов: ${imp.accept.length}`); setPending(null); }}>Добавить {pending.accept.length}</button>
            <button className="btn ghost" onClick={() => setPending(null)}>Отмена</button>
          </div>
        }>
          <div className="stack" data-testid="barcode-import">
            <p style={{ margin: 0 }}>Новых связей: <b>{pending.accept.length}</b>. Уже есть: {pending.same}.</p>
            {pending.conflicts.length > 0 && <div className="stack"><b>Не меняю: код уже связан с другим товаром ({pending.conflicts.length})</b>
              {pending.conflicts.slice(0, 20).map((c) => <div key={c.line} className="small">Строка {c.line}, {c.code}: сейчас {name(c.current)}, в файле {name(c.incoming)}</div>)}
              <span className="small muted">Если в файле правильно, измени связь вручную в списке.</span></div>}
            {pending.rejected.length > 0 && <div className="stack"><b>Пропущено строк: {pending.rejected.length}</b>
              {pending.rejected.slice(0, 20).map((r) => <div key={r.line} className="small">Строка {r.line}: {r.reason}</div>)}
              {pending.rejected.length > 20 && <span className="small muted">и ещё {pending.rejected.length - 20}</span>}</div>}
          </div>
        </Sheet>
      )}
    </details>
  );
}
