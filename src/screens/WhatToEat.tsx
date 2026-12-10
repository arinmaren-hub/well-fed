import { useEffect, useMemo, useState } from 'react';
import { useSwipeBack } from '../ui/SwipeBack';
import { useStore } from '../app/store';
import { markShown, rejected } from '../domain/prefs';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem } from '../domain/types';
import { firstShownIndex, generateVariants, scoreCombo, situationMeal, SITUATIONS, type Situation, type Variant } from '../recommend/engine';
import { isFasting } from '../recommend/engine';
import { fridgeMap } from '../recommend/engine';
import { recentProductIds, dayBudget, mealBudget } from '../domain/day';
import { Icon } from '../ui/Icon';
import { VariantCard } from '../ui/VariantCard';

type Source = 'home' | 'shop' | 'cafe' | 'any';
const SOURCES: { id: Source; label: string }[] = [
  { id: 'home', label: 'Из того, что дома' },
  { id: 'shop', label: 'Куплю в магазине' },
  { id: 'cafe', label: 'Поем в кафе' },
  { id: 'any', label: 'Неважно, реши сама' },
];

export function WhatToEat({ initial, onRestaurant, onBack }: { initial?: Situation; onRestaurant: () => void; onBack: () => void }) {
  const { ctx, update, data } = useStore();
  const [situation, setSituation] = useState<Situation | null>(initial ?? (situationMeal('surprise', new Date().getHours()) as Situation));
  const [seed, setSeed] = useState(0);
  const [overrides, setOverrides] = useState<Record<number, Variant>>({});
  const [shownKeys, setShownKeys] = useState<Set<string>>(new Set());
  const [source, setSource] = useState<Source>(initial === 'fridge' ? 'home' : 'any');
  const [showAll, setShowAll] = useState(false);

  const result = useMemo(() => {
    if (!situation) return null;
    const c0 = ctx();
    // «Куплю в магазине»: только товары магазина, без блюд кафе; «Из того, что дома»: только подтверждённое в холодильнике
    const c = source === 'shop' ? { ...c0, products: c0.products.filter((p) => !p.venue) } : c0;
    return generateVariants(c, { situation, fridgeOnly: source === 'home' || situation === 'fridge', seed, excludeKeys: shownKeys });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situation, source, seed, data.prefs.disliked.length]);

  // Сначала один лучший вариант, остальные по просьбе. Голодному лучший — сытный, иначе сбалансированный; то, что уже дома, — раньше.
  const ordered = useMemo(() => {
    if (!result) return [];
    const vs = result.variants.map((v, idx) => ({ v, idx }));
    const best = firstShownIndex(result.variants, situation ?? undefined, data.fridge, ctx().today);
    if (best > 0) vs.unshift(...vs.splice(best, 1));
    return vs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, situation]);
  const visible = showAll ? ordered : ordered.slice(0, 1);
  const chooseSource = (s: Source) => {
    if (s === 'cafe') { onRestaurant(); return; }
    setSource(s); setSeed(0); setOverrides({}); setShownKeys(new Set()); setShowAll(false);
    if (!situation || situation === 'fridge') setSituation(situationMeal('surprise', new Date().getHours()) as Situation);
  };

  // Запоминаем показанное — в следующий раз подбор предложит что-то другое
  useEffect(() => {
    if (!result?.variants.length) return;
    const ids = result.variants.flatMap((v) => [...v.items.map((i) => i.productId), ...(v.optional ? [v.optional.item.productId] : [])]);
    update((d) => ({ ...d, prefs: markShown(d.prefs, ids, ctx().today) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const meal = situation ? situationMeal(situation, new Date().getHours()) : 'lunch';

  const another = (v: Variant) => {
    update((d) => ({ ...d, prefs: rejected(d.prefs, v.items.map((i) => i.productId)) }));
    setShownKeys((s) => new Set([...s, v.key]));
    setOverrides({});
    setSeed((x) => x + 1);
  };

  const changeItems = (idx: number, v: Variant, items: ComboItem[]) => {
    const c = ctx();
    const b = dayBudget(c.profile, c.diary, c.today, c.hour);
    const mb = mealBudget(c.profile, b, meal);
    const re = scoreCombo(items, { ctx: c, meal, situation: situation!, kcalTarget: mb.kcal, proteinTarget: mb.protein, recent: recentProductIds(c.diary, c.today, 5), fridgeIds: fridgeMap(c.fridge, c.today), userEdited: true });
    if (re) setOverrides((o) => ({ ...o, [idx]: { ...re, tier: v.tier } }));
  };

  const swipeBack = useSwipeBack(onBack);
  return (
    <div className="stack-l" {...swipeBack}>
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Назад"><Icon name="back" /></button>
        <span className="logo">Что мне поесть?</span>
        <span style={{ width: 44 }} />
      </div>
      <div className="chips wrap" role="group" aria-label="Откуда еда">
        {SOURCES.map((x) => <button key={x.id} className="chip" aria-pressed={x.id !== 'cafe' && source === x.id} onClick={() => chooseSource(x.id)}>{x.label}</button>)}
      </div>
      <div className={situation ? 'chips' : 'chips wrap'} role="group" aria-label="Чего хочется">
        {SITUATIONS.filter((s) => s.id !== 'restaurant' && s.id !== 'fridge').map((s) => (
          <button key={s.id} className="chip" aria-pressed={situation === s.id}
            onClick={() => { setSituation(s.id as Situation); setSeed(0); setOverrides({}); setShownKeys(new Set()); setShowAll(false); }}>
            {s.label}
          </button>
        ))}
      </div>
      {situation && result && (
        <>
          <p className="muted small" style={{ margin: 0 }}>
            {source === 'home' ? 'Только из того, что записано в холодильнике.' : source === 'shop' ? 'Из того, что можно купить в магазине.' : ''}{' '}
            {situation === 'hot' ? 'Хочется горячего? Вот несколько вариантов.' : situation === 'sweet' ? 'Сладкое вполне можно вписать в день.' : situation === 'fridge' ? 'Вот что можно собрать из твоих покупок.' : `Подбираю на ${MEAL_LABEL[meal].toLowerCase()} с учётом того, что уже съедено сегодня.`}
          </p>
          {visible.map(({ v, idx }) => {
            const shown = overrides[idx] ?? v;
            return <VariantCard key={shown.key} combo={shown} tier={shown.tier} meal={meal} onAnother={() => another(v)} onChange={(items) => changeItems(idx, v, items)} />;
          })}
          {!showAll && ordered.length > 1 && <button className="btn ghost small" onClick={() => setShowAll(true)}>Ещё варианты ({ordered.length - 1})</button>}
          {result.note && <p className="tip">{result.note}</p>}
          {isFasting(data.profile!) && (
            <p className="tiny muted" style={{ margin: 0 }}>
              Пост: без мяса, молочного и яиц{data.profile!.diet.includes('пост, рыба можно') ? ', рыба можно' : ''}. Белка в пост меньше, это нормально, я не гонюсь за полной нормой.
              Постный белок: хумус, фасоль, нут, чечевица, тофу, орехи{data.profile!.diet.includes('пост, рыба можно') ? ', рыба и морепродукты' : ''}.
            </p>
          )}
          {(situation === 'fridge' || source === 'home') && !result.variants.length && (
            <p className="tip">Из записанных в холодильнике продуктов полноценный приём не собрать. В «Я в магазине» подскажу, что докупить.</p>
          )}
        </>
      )}
    </div>
  );
}
