import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../app/store';
import { markShown, rejected } from '../domain/prefs';
import { MEAL_LABEL } from '../domain/targets';
import type { ComboItem } from '../domain/types';
import { generateVariants, scoreCombo, situationMeal, SITUATIONS, type Situation, type Variant } from '../recommend/engine';
import { isFasting } from '../recommend/engine';
import { fridgeMap } from '../recommend/engine';
import { recentProductIds, dayBudget, mealBudget } from '../domain/day';
import { Icon } from '../ui/Icon';
import { VariantCard } from '../ui/VariantCard';

export function WhatToEat({ initial, onRestaurant, onBack }: { initial?: Situation; onRestaurant: () => void; onBack: () => void }) {
  const { ctx, update, data } = useStore();
  const [situation, setSituation] = useState<Situation | null>(initial ?? null);
  const [seed, setSeed] = useState(0);
  const [overrides, setOverrides] = useState<Record<number, Variant>>({});
  const [shownKeys, setShownKeys] = useState<Set<string>>(new Set());

  const result = useMemo(() => {
    if (!situation) return null;
    const c = ctx();
    return generateVariants(c, { situation, fridgeOnly: situation === 'fridge', seed, excludeKeys: shownKeys });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situation, seed, data.prefs.disliked.length]);

  // Запоминаем показанное — в следующий раз подбор предложит что-то другое
  useEffect(() => {
    if (!result?.variants.length) return;
    const ids = result.variants.flatMap((v) => v.items.map((i) => i.productId));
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
    const re = scoreCombo(items, { ctx: c, meal, situation: situation!, kcalTarget: mb.kcal, proteinTarget: mb.protein, recent: recentProductIds(c.diary, c.today, 5), fridgeIds: fridgeMap(c.fridge, c.today) });
    if (re) setOverrides((o) => ({ ...o, [idx]: { ...re, tier: v.tier } }));
  };

  return (
    <div className="stack-l">
      <div className="topbar">
        <button className="icon-btn" onClick={onBack} aria-label="Назад"><Icon name="back" /></button>
        <span className="logo">Что мне поесть?</span>
        <span style={{ width: 44 }} />
      </div>
      {!situation && <p className="muted" style={{ margin: 0 }}>Давай подберём что-нибудь вкусное. Какая ситуация?</p>}
      <div className={situation ? 'chips' : 'chips wrap'}>
        {SITUATIONS.map((s) => (
          <button key={s.id} className="chip" aria-pressed={situation === s.id}
            onClick={() => { if (s.id === 'restaurant') onRestaurant(); else { setSituation(s.id); setSeed(0); setOverrides({}); setShownKeys(new Set()); } }}>
            {s.label}
          </button>
        ))}
      </div>
      {situation && result && (
        <>
          <p className="muted small" style={{ margin: 0 }}>
            {situation === 'hot' ? 'Хочется горячего? Вот несколько вариантов.' : situation === 'sweet' ? 'Сладкое вполне можно вписать в день.' : situation === 'fridge' ? 'Вот что можно собрать из твоих покупок.' : `Подбираю на ${MEAL_LABEL[meal].toLowerCase()} с учётом того, что уже съедено сегодня.`}
          </p>
          {result.variants.map((v, idx) => {
            const shown = overrides[idx] ?? v;
            return <VariantCard key={shown.key} combo={shown} tier={shown.tier} meal={meal} onAnother={() => another(v)} onChange={(items) => changeItems(idx, v, items)} />;
          })}
          {result.note && <p className="tip">{result.note}</p>}
          {isFasting(data.profile!) && (
            <p className="tiny muted" style={{ margin: 0 }}>
              Пост: без мяса, молочного и яиц{data.profile!.diet.includes('пост, рыба можно') ? ', рыба можно' : ''}. Белка в пост меньше, это нормально, я не гонюсь за полной нормой.
              Постный белок: хумус, фасоль, нут, чечевица, тофу, орехи{data.profile!.diet.includes('пост, рыба можно') ? ', рыба и морепродукты' : ''}.
            </p>
          )}
          {situation === 'fridge' && !result.variants.length && (
            <p className="tip">Дома пока не из чего собрать полноценный приём пищи. Попробуй «Я в магазине», там подскажу, что докупить.</p>
          )}
        </>
      )}
    </div>
  );
}
