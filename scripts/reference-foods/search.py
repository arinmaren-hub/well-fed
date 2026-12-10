"""Поиск записей в исходных наборах: `python3 scripts/reference-foods/search.py sr persimmon [raw]`.
Печатает ID, название, ккал/Б/Ж/У/клетчатку и порции — чтобы выбрать запись для curation.txt."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import sources as S

key, *words = sys.argv[1:]
words = [w.lower() for w in words]
if key == 'cofid':
    for code, r in S.load_cofid().items():
        if all(w in (r['desc'] or '').lower() for w in words):
            print(code, '|', r['desc'], '| edible', r['edible'], '| kcal', r.get('kcal'), 'P', r.get('prot'), 'F', r.get('fat'), 'C', r.get('carb'), 'fib', r.get('fiber_aoac'))
else:
    for fid, r in S.load_fdc(key).items():
        if all(w in r['desc'].lower() for w in words):
            n = r['nut']
            print(fid, '|', r['desc'], '| kcal', n.get('208', n.get('958')), 'P', n.get('203'), 'F', n.get('204'), 'C', n.get('205'), 'fib', n.get('291'), '|', '; '.join(f'{p[0]}={p[2]:g}g' for p in r['portions'][:6]))
