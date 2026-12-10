"""Сводка замера клетчатки: python3 audit/fiber/summarize.py docs/fiber/before [docs/fiber/after]"""
import json, sys, statistics as st
from collections import Counter

def summ(d):
    days = json.load(open(f'{d}/longitudinal.json'))
    out = {}
    fl, fk, fh, fly, pr, kc, prod, pl = [], [], [], [], [], [], [], []
    meals = 0; wg = 0; leg = 0; veg = 0; lowfib_highprot = 0; dish_rep_same_day = 0; src_rep_same_day = 0; items = 0; big = 0
    dish_ctr = Counter(); src_ctr = Counter(); titles = Counter()
    for day in days:
        ms = day['meals']
        if not ms: continue
        fl.append(sum(m['fiber']['low'] for m in ms)); fh.append(sum(m['fiber']['high'] for m in ms)); fly.append(sum(m['fiber']['likely'] for m in ms))
        fk.append(sum(m['fiber']['knownPart'] for m in ms))
        pr.append(sum(m['protein'] for m in ms)); kc.append(sum(m['kcal'] for m in ms)); prod.append(sum(m['produceG'] for m in ms))
        pl.append(len(set(x for m in ms for x in m['plants'])))
        seen_d, seen_s = set(), set()
        for m in ms:
            meals += 1; items += m['items']; big += m['items'] >= 3
            wg += 'wholegrain' in m['plants']; leg += 'legume' in m['plants']; veg += m['produceG'] >= 100
            if m['fiber']['likely'] < 2 and m['protein'] >= 30: lowfib_highprot += 1
            ds = set(x for x in m['dishes'] if x not in ('salad',)); ss = set(x for x in m['sources'] if x != 'legume')
            if ds & seen_d: dish_rep_same_day += 1
            if ss & seen_s: src_rep_same_day += 1
            seen_d |= ds; seen_s |= ss
            dish_ctr.update(m['dishes']); src_ctr.update(m['sources']); titles[m['title']] += 1
    r = lambda a: round(st.mean(a), 1)
    q = lambda a, x: round(sum(1 for v in a if v >= x) / len(a) * 100)
    out['days'] = len(fl); out['meals'] = meals
    out['kcal/day'] = r(kc); out['protein/day'] = r(pr)
    out['fiber/day known (ref only)'] = r(fk)
    out['fiber/day low..likely..high'] = f'{r(fl)} .. {r(fly)} .. {r(fh)}'
    out['days fiber likely >=25 %'] = q(fly, 25); out['days fiber low >=20 %'] = q(fl, 20)
    out['produce g/day'] = r(prod); out['days produce >=400 %'] = q(prod, 400)
    out['plant groups/day'] = r(pl)
    out['meals with wholegrain %'] = round(wg / meals * 100); out['meals with legume %'] = round(leg / meals * 100)
    out['meals with >=100 g veg/fruit %'] = round(veg / meals * 100)
    out['high-protein low-fiber meals %'] = round(lowfib_highprot / meals * 100)
    out['same dish type twice a day (meals) %'] = round(dish_rep_same_day / meals * 100)
    out['same protein source twice a day (meals) %'] = round(src_rep_same_day / meals * 100)
    out['items/meal'] = round(items / meals, 2); out['meals with 3+ items %'] = round(big / meals * 100)
    out['distinct dishes'] = len(titles); out['dish types'] = dict(dish_ctr.most_common(8)); out['sources'] = dict(src_ctr.most_common(8))
    return out

res = [summ(d) for d in sys.argv[1:]]
keys = list(res[0].keys())
for k in keys:
    print(f'{k:42s} ' + ' | '.join(str(r[k]) for r in res))
