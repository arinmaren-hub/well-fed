# Объединяет выгрузки групп персон одного сида: merge.py <work> <seed> → <work>/merged/s<seed>/
import json, glob, sys, os
work, seed = sys.argv[1], sys.argv[2]
out = f'{work}/merged/s{seed}'
os.makedirs(out, exist_ok=True)
for kind in ('days', 'plans', 'history'):
  allx = []
  for g in sorted(glob.glob(f'{work}/raw/s{seed}/*/{kind}-seed{seed}.json')): allx += json.load(open(g))
  json.dump(allx, open(f'{out}/{kind}-seed{seed}.json', 'w'), ensure_ascii=False)
