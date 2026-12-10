"""Сборка общего справочника продуктов src/data/reference/foods.json из исходных наборов.

    python3 scripts/reference-foods/build.py fetch   # скачать USDA FDC и UK CoFID в кэш (sha256 зафиксированы)
    python3 scripts/reference-foods/build.py         # собрать foods.json из curation.txt

Ручная часть — только curation.txt: какой записи источника соответствует продукт, русское название, синонимы,
подходящие бытовые меры. Все цифры питательности берутся из источника; если значения в источнике нет — null.
Подробности формата — в README.md рядом.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import sources as S  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'src' / 'data' / 'reference' / 'foods.json'
CURATION = Path(__file__).parent / 'curation.txt'
DATASET_VERSION = '2026-12-10.1'

# Формы слова для 1, 2, 5 — общие для всех продуктов (у штуки можно переопределить в curation.txt)
UNIT_FORMS = {
    'piece': ('штука', 'штуки', 'штук'),
    'half': ('половинка', 'половинки', 'половинок'),
    'quarter': ('четвертинка', 'четвертинки', 'четвертинок'),
    'slice': ('ломтик', 'ломтика', 'ломтиков'),
    'slice_thin': ('тонкий ломтик', 'тонких ломтика', 'тонких ломтиков'),
    'slice_thick': ('толстый ломтик', 'толстых ломтика', 'толстых ломтиков'),
    'tsp': ('ч. л.', 'ч. л.', 'ч. л.'),
    'tsp_heaped': ('ч. л. с горкой', 'ч. л. с горкой', 'ч. л. с горкой'),
    'tbsp': ('ст. л.', 'ст. л.', 'ст. л.'),
    'tbsp_heaped': ('ст. л. с горкой', 'ст. л. с горкой', 'ст. л. с горкой'),
    'handful': ('горсть', 'горсти', 'горстей'),
    'half_handful': ('полгорсти', 'полгорсти', 'полгорсти'),
    'sprig': ('веточка', 'веточки', 'веточек'),
    'pinch': ('щепотка', 'щепотки', 'щепоток'),
    'bunch': ('пучок', 'пучка', 'пучков'),
    'leaf': ('лист', 'листа', 'листьев'),
    'clove': ('зубчик', 'зубчика', 'зубчиков'),
    'cup': ('чашка', 'чашки', 'чашек'),
    'glass': ('стакан', 'стакана', 'стаканов'),
    'layer_thin': ('тонкий слой', 'тонких слоя', 'тонких слоёв'),
    'layer': ('обычный слой', 'обычных слоя', 'обычных слоёв'),
    'layer_generous': ('щедрый слой', 'щедрых слоя', 'щедрых слоёв'),
    'cube': ('кубик', 'кубика', 'кубиков'),
    'grated': ('ст. л. тёртого', 'ст. л. тёртого', 'ст. л. тёртого'),
    'portion': ('порция', 'порции', 'порций'),
    'small_piece': ('небольшой кусочек', 'небольших кусочка', 'небольших кусочков'),
    'fillet': ('филе', 'филе', 'филе'),
    'stalk': ('стебель', 'стебля', 'стеблей'),
    'head': ('кочан', 'кочана', 'кочанов'),
    'bag': ('пакетик', 'пакетика', 'пакетиков'),
    'package': ('упаковка', 'упаковки', 'упаковок'),
    'can': ('банка', 'банки', 'банок'),
}
ALLERGENS = {'глютен', 'молоко', 'яйцо', 'рыба', 'ракообразные', 'моллюски', 'орехи', 'арахис', 'соя', 'кунжут', 'горчица', 'сельдерей'}
GROUPS = set('vegetable mushroom legume fruit berry herb greens nut seed oil butter spread sauce condiment spice bread bakery grain cereal pasta dairy cheese egg meat poultry offal sausage fish seafood sweet sweetener drink prepared'.split())
STATES = set('raw cooked boiled fried baked grilled steamed dry prepared fresh dried canned frozen smoked pickled roasted ready'.split())
DS_NAME = {'sr': 'USDA SR Legacy', 'fnd': 'USDA Foundation', 'fndds': 'USDA FNDDS', 'cofid': 'UK CoFID 2021'}


def r1(x: float | None) -> float | None:
    if x is None:
        return None
    return round(x, 1) if x >= 1 or x == 0 else round(x, 2)


def fmt_g(x: float) -> str:
    return (f'{x:.1f}' if x % 1 else f'{x:.0f}').replace('.', ',')


def cofid_num(v) -> float | None:
    """'N' (не измерено) и пустое — неизвестно; 'Tr' (следы) — 0."""
    if v is None or str(v).strip() in ('', 'N'):
        return None
    s = str(v).strip()
    if s == 'Tr':
        return 0.0
    return float(s)


class Err(Exception):
    pass


def parse(path: Path):
    rows = []
    for ln, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
        if not line.strip() or line.lstrip().startswith('#'):
            continue
        cols = [c.strip() for c in line.split('|')]
        if len(cols) < 9:
            raise Err(f'{path.name}:{ln}: мало колонок ({len(cols)})')
        cols += [''] * (12 - len(cols))
        rows.append((ln, cols[:12]))
    return rows


def main() -> None:
    if sys.argv[1:] == ['fetch']:
        S.fetch()
        return
    rows = parse(CURATION)
    need = {c[6].split(':')[0] for _, c in rows}
    fdc = {k: S.load_fdc(k) for k in ('sr', 'fnd', 'fndds') if k in need}
    cofid = S.load_cofid()
    foods, errors, seen = [], [], set()
    for ln, (fid, name, syn, group, state, variant, src, units, edible, unc, allerg, note) in rows:
        try:
            if fid in seen:
                raise Err('повтор ID')
            seen.add(fid)
            if group not in GROUPS or state not in STATES:
                raise Err(f'группа/состояние {group}/{state}')
            ds, _, rec = src.partition(':')
            notes = [note] if note else []
            if ds == 'cofid':
                c = cofid.get(rec) or (_ for _ in ()).throw(Err(f'нет записи CoFID {rec}'))
                per = {'kcal': cofid_num(c['kcal']), 'protein': cofid_num(c['prot']), 'fat': cofid_num(c['fat']),
                       'carbs': cofid_num(c['carb']), 'fiber': cofid_num(c['fiber_aoac'])}
                if per['fiber'] is None and cofid_num(c.get('nsp')) is not None:
                    notes.append(f'клетчатка по AOAC не измерена (NSP {fmt_g(cofid_num(c["nsp"]))} г — другой метод, не подставляем)')
                source = {'dataset': S.SOURCES['cofid']['dataset'], 'version': S.SOURCES['cofid']['version'], 'recordId': rec, 'name': c['desc']}
                portions = []
            else:
                d = fdc[ds].get(rec) or (_ for _ in ()).throw(Err(f'нет записи {ds}:{rec}'))
                n = d['nut']
                kcal = n.get(S.N_KCAL, n.get(S.N_KCAL_ATW_SPEC, n.get(S.N_KCAL_ATW_GEN)))
                carb = n.get(S.N_CARB, n.get('205.2'))
                fib = n.get(S.N_FIBER)
                if carb is not None and fib is not None:
                    carbs = max(0.0, carb - fib)
                else:
                    carbs = carb
                    if carb:
                        notes.append('клетчатка в источнике не указана; углеводы могут её включать')
                per = {'kcal': kcal, 'protein': n.get(S.N_PROT), 'fat': n.get(S.N_FAT), 'carbs': carbs, 'fiber': fib}
                source = {'dataset': S.SOURCES[ds]['dataset'], 'version': S.SOURCES[ds]['version'], 'recordId': rec, 'name': d['desc']}
                portions = d['portions']
            if per['kcal'] is None:
                raise Err('в источнике нет калорийности — выбери другую запись')
            per = {k: (round(v) if k == 'kcal' and v is not None else r1(v)) for k, v in per.items()}
            food = {'id': fid, 'name': name, 'synonyms': [s.strip().lower() for s in syn.split(',') if s.strip()],
                    'group': group, 'state': state}
            if variant:
                food['variant'] = variant
            food['per100'] = per
            if edible:
                eds, _, erec = edible.partition(':')
                if eds != 'cofid':
                    raise Err('доля съедобной части — только cofid:<код>')
                e = cofid_num(cofid.get(erec, {}).get('edible'))
                if not e:
                    raise Err(f'нет доли съедобной части в CoFID {erec}')
                if e < 1:
                    food['edibleShare'] = round(e, 2)
                    food['edibleShareSource'] = f'UK CoFID 2021, {erec} «{cofid[erec]["desc"]}»'
            food['units'] = parse_units(units, portions, f'{DS_NAME.get(ds, ds)} {rec}')
            food['source'] = source
            if unc not in ('low', 'medium', 'high'):
                raise Err(f'uncertainty {unc!r}')
            food['uncertainty'] = unc
            if allerg:
                known = allerg.endswith('!')
                al = [a.strip() for a in allerg.rstrip('!').split(',') if a.strip()]
                bad = [a for a in al if a not in ALLERGENS]
                if bad:
                    raise Err(f'аллергены не из словаря: {bad}')
                food['allergens'] = al
                if known:
                    food['allergensKnown'] = True
            if notes:
                food['note'] = '; '.join(notes)
            foods.append(food)
        except Err as e:
            errors.append(f'curation.txt:{ln} {fid}: {e}')
    if errors:
        print('\n'.join(errors))
        raise SystemExit(f'{len(errors)} ошибок, foods.json не записан')
    out = {'schemaVersion': 1, 'datasetVersion': DATASET_VERSION, 'attribution': S.ATTRIBUTION, 'foods': foods}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')).replace('},{"id"', '},\n{"id"') + '\n', encoding='utf-8')
    by = {}
    for f in foods:
        by[f['group']] = by.get(f['group'], 0) + 1
    print(f'{len(foods)} продуктов → {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} КБ)')
    print(', '.join(f'{k} {v}' for k, v in sorted(by.items(), key=lambda x: -x[1])))


UNIT_RE = re.compile(r'^(?P<id>[a-z_]+)(?P<star>\*)?(?:\((?P<forms>[^)]*)\))?=(?P<how>[pe]):(?P<arg>.+)$')


def parse_units(spec: str, portions, src_label: str):
    out = []
    for part in [p.strip() for p in spec.split(';') if p.strip()]:
        m = UNIT_RE.match(part)
        if not m:
            raise Err(f'мера {part!r}: формат id[*][(ф1/ф2/ф5)]=p:<порция>[*k] | e:<граммы>:<почему>')
        uid = m['id']
        if uid not in UNIT_FORMS:
            raise Err(f'неизвестная мера {uid}')
        forms = tuple(m['forms'].split('/')) if m['forms'] else UNIT_FORMS[uid]
        if len(forms) != 3:
            raise Err(f'мера {uid}: нужно три формы')
        if m['how'] == 'p':
            # p:<порция>/N — точный пересчёт (5 веточек ÷ 5, 1 ст. л. ÷ 3 = 1 ч. л.); p:<порция>*k — оценка
            dm = re.match(r'^(.*)/(\d+)$', m['arg'])
            if dm:
                arg, k = dm.group(1), dm.group(2)
                mult, exact = 1 / float(k), True
            else:
                arg, _, k = m['arg'].partition('*')
                mult, exact = (float(k.replace(',', '.')) if k else 1.0), False
            a = arg.lower()
            hit = next((p for p in portions if p[0].lower() in (a, '1 ' + a)), None) \
                or next((p for p in portions if a in p[0].lower()), None)
            if not hit:
                raise Err(f'мера {uid}: нет порции «{arg}» в источнике ({"; ".join(p[0] for p in portions) or "порций нет"})')
            grams = hit[2] * mult
            if exact:
                tail = f' ÷ {k}'
            elif k and mult < 1 and abs(1 / mult - round(1 / mult)) < 0.01:
                tail = f' ÷ {round(1 / mult)} (оценка)'
            elif k:
                tail = f' × {f"{mult:.3g}".replace(".", ",")} (оценка)'
            else:
                tail = ''
            source = f'{src_label}: {hit[0]} = {fmt_g(hit[2])} г{tail}'
        else:
            g, _, why = m['arg'].partition(':')
            grams = float(g.replace(',', '.'))
            if not why.strip():
                raise Err(f'мера {uid}: у оценки нужна причина')
            source = f'оценка: {why.strip()}'
        u = {'id': uid, 'forms': list(forms), 'grams': round(grams, 1), 'source': source}
        if u['grams'] <= 0:
            raise SystemExit(f'{uid}: вес меры округлился до 0')
        if m['star']:
            u['default'] = True
        out.append(u)
    if out and not any(u.get('default') for u in out):
        out[0]['default'] = True
    return out


if __name__ == '__main__':
    try:
        main()
    except Err as e:
        raise SystemExit(str(e))
