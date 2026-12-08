#!/usr/bin/env python3
"""Аудит 2: помечает к уточнению (review) варианты Skuratov с неправдоподобными данными по молоку:
кокосовое/миндальное > 1,6× коровьего того же объёма; «низколактозное» с нулевым жиром при жирном коровьем
(низколактозное молоко по жирности как обычное — похоже на перепутанное обезжиренное)."""
import json
P = 'src/data/venues/skuratov-msk.json'
d = json.load(open(P))
n = 0
for i in d['items']:
    cow = {v['size']: v['nutrition'] for v in i['variants'] if v['milk'] == 'коровье' and v.get('nutrition')}
    for v in i['variants']:
        nu = v.get('nutrition'); m = v['milk']
        if not nu or m in (None, 'коровье') or v['size'] not in cow: continue
        cn = cow[v['size']]
        bad = (m in ('кокосовое', 'миндальное') and nu['kcal'] > 1.6 * cn['kcal']) or (m == 'низколактозное' and nu['fat'] == 0 and cn['fat'] >= 3)
        if bad and not v.get('review'):
            v['review'] = True; n += 1
json.dump(d, open(P, 'w'), ensure_ascii=False, indent=1)
print('помечено', n)
