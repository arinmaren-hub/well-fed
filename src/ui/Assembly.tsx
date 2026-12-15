// 1.32.0: «Собрать самому» в «Холодильнике»: простые сборки из того, что подтверждённо есть дома, и твоё блюдо.
// Добавки — кнопками: не выбраны заранее, в калории и списание входят только выбранные.
import { useMemo, useState } from 'react';
import { useStore } from '../app/store';
import { todayISO } from '../domain/dates';
import { expandDish } from '../domain/dishes';
import { itemGrams, itemOpt } from '../domain/quickResolve';
import { householdLabel } from '../domain/householdUnits';
import { nutrientsFor } from '../domain/nutrition';
import type { EntryOrigin, MealType } from '../domain/types';
import { assemblyDraft, assemblyIdeas, dishIdea, type AssemblyIdea } from '../recommend/assembly';
import { QuickEntrySheet } from './QuickEntry';
import type { DraftItem } from '../domain/quickResolve';

const nameOf = (s: string) => s.split(/[,(«]/)[0].trim();

export function AssemblySection({ meal }: { meal: MealType }) {
  const { data, product, ctx } = useStore();
  const today = todayISO();
  const stock = useMemo(() => ctx().fridge, [data.fridge, data.pantry]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideas = useMemo(() => assemblyIdeas(stock, product, meal, today, data.tastePairs, 2, { diary: data.diary, prefs: data.prefs }), [stock, meal, today, data.tastePairs, product, data.diary, data.prefs]);
  const dish = useMemo(() => dishIdea(stock, data.dishes, today), [stock, data.dishes, today]);
  const [open, setOpen] = useState<{ items: DraftItem[]; taste?: string[]; origin?: EntryOrigin } | null>(null);
  if (!ideas.length && !dish) return null;
  return (
    <section className="stack" data-testid="assembly">
      <h2>Собрать самому</h2>
      <p className="small muted" style={{ margin: 0 }}>Минут за 5, без готовки. Всё нужное есть дома.</p>
      {dish && (
        <div className="card stack" style={{ gap: 6 }} data-testid="assembly-dish">
          <b>{dish.name}</b>
          <span className="small muted">Твоё блюдо · {dish.items.map((i) => nameOf(product(i.productId)?.name ?? '')).join(', ')}</span>
          <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen({ items: expandDish(dish, product, { data }) })}>Съедено</button>
        </div>
      )}
      {/* 1.44.0: сборка — идея приложения (принятое предложение); своё сохранённое блюдо помечается как saved по строкам блюда */}
      {ideas.map((idea) => <IdeaCard key={idea.tpl.id} idea={idea} onEat={(items, taste) => setOpen({ items, taste, origin: 'recommended' })} />)}
      {open && <QuickEntrySheet initial={{ ...open, meal }} onClose={() => setOpen(null)} />}
    </section>
  );
}

function IdeaCard({ idea, onEat }: { idea: AssemblyIdea; onEat: (items: DraftItem[], taste: string[]) => void }) {
  const { data } = useStore();
  const [chosen, setChosen] = useState<string[]>([]);
  const items = assemblyDraft(idea, chosen, { data });
  const kcal = items.reduce((s, d) => s + (d.product ? nutrientsFor(d.product, itemGrams(d)).kcal : 0), 0);
  // «1 помидор», а не «помидор 1 помидор»: штучная мера уже называет продукт
  const line = items.map((d) => d.optId.startsWith('piece') ? householdLabel(itemOpt(d), d.count) : `${nameOf(d.product!.name).toLowerCase()} ${d.optId === 'g' || d.optId === 'ml' ? `${d.count} ${d.optId === 'ml' ? 'мл' : 'г'}` : householdLabel(itemOpt(d), d.count)}`).join(' · ');
  return (
    <div className="card stack assembly-card" style={{ gap: 8 }} data-testid="assembly-idea">
      <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
        <b className="grow">{idea.tpl.name}</b>
        <span className="small muted">≈ {Math.round(kcal)} ккал</span>
      </div>
      <span className="small">{line}</span>
      <span className="tiny muted">{idea.tpl.howto}</span>
      {idea.adds.length > 0 && (
        <div className="chips wrap" role="group" aria-label="По желанию">
          <span className="small muted" style={{ alignSelf: 'center' }}>По желанию:</span>
          {idea.adds.map(({ add }) => (
            <button key={add.id} className="chip" aria-pressed={chosen.includes(add.id)} onClick={() => setChosen((c) => (c.includes(add.id) ? c.filter((x) => x !== add.id) : [...c, add.id]))}>{add.label}</button>
          ))}
        </div>
      )}
      <button className="btn small" style={{ alignSelf: 'flex-start' }} onClick={() => onEat(items, chosen.map((id) => `${idea.tpl.id}|${id}`))}>Съедено</button>
    </div>
  );
}
