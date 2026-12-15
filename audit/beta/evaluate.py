#!/usr/bin/env python3
"""Pre-Beta audit: независимая оценка результатов симуляции.

Оракул намеренно НЕ повторяет правила движка (engine.ts / courses.ts): своя классификация блюд по названию,
свои нормы порций (типичные порции общепита и упаковок «на одного»), своя оценка потребности
(Харрис — Бенедикт, пересмотр Roza & Shizgal 1984, коэффициенты активности ВОЗ/ФАО), свои нормы белка
(0,8–1,2 г/кг, для активных 1,4–1,8 г/кг; при ИМТ > 30 — на скорректированный вес) и клетчатки (≥25 г).

python3 audit/beta/evaluate.py <days.json> <plans.json> <history.json> <probes.json> <outdir>
"""
import csv, json, math, re, sys, collections

days_f, plans_f, hist_f, probes_f, out = sys.argv[1:6]
import os
os.makedirs(out, exist_ok=True)
ROLE = {}
for f in ('azbuka', 'generic', 'karavaevy', 'm2', 'vkusnoitochka'):
  for pr in json.load(open(os.path.join(os.path.dirname(__file__), '../../src/data/stores', f + '.json')))['products']: ROLE[pr['id']] = pr['role']
D = json.load(open(days_f)); P = json.load(open(plans_f)); H = json.load(open(hist_f)); PR = json.load(open(probes_f))
# После этапа 4: у продуктов общего справочника (reference) и своих продуктов нет записи в файлах магазинов — раньше оценщик
# считал их «блюдом» (role 'meal'), и «кефир + банан» засчитывался как «два основных». Роль берём из того, что вывело приложение.
def _collect_roles(obj):
  if isinstance(obj, dict):
    if 'id' in obj and obj.get('role') and obj['id'] not in ROLE: ROLE[obj['id']] = obj['role']
    for v in obj.values(): _collect_roles(v)
  elif isinstance(obj, list):
    for v in obj: _collect_roles(v)
_collect_roles(D); _collect_roles(P)
ROLE_MISSING = set()

PERS = {
  'B1-ready-lose': dict(sex='m', age=41, h=182, w=114, act='low', mode='lose', veg=False, likes=r'котлет|куриц|плов|бефстроган|паст|борщ|суп|гуляш|пельмен|сырник|омлет|говяд|язык|картоф', dislikes=r'тофу|киноа|хумус|чиа|смузи|авокадо|спарж|рукол|кус-кус|кускус|булгур|полб'),
  'B2-female-maintain': dict(sex='f', age=33, h=166, w=60, act='moderate', mode='maintain', veg=False, likes=r'салат|рыб|лосос|треск|творог|йогурт|овощ|гречк|суп|индейк|ягод|голубик|киви', dislikes=r'пельмен|сосиск|колбас|бургер|майонез|наггетс|жарен'),
  'B3-active-maintain': dict(sex='m', age=28, h=180, w=78, act='very_high', mode='maintain', veg=False, likes=r'куриц|говяд|рис|гречк|омлет|творог|паст|лосос|индейк|стейк|котлет|кебаб|банан', dislikes=r'печень|холодец|студен|заливн'),
  'B4-low-activity': dict(sex='f', age=67, h=160, w=70, act='low', mode='maintain', veg=False, likes=r'каш|суп|щи|творог|рыб|треск|котлет|овощ|сырник|запеканк|кефир|яблок|гречк', dislikes=r'остр|чили|кимчи|том ям|карри|суши|ролл|поке|тартар|кесадиль|буррито|по-корейски'),
  'B5-vegetarian': dict(sex='f', age=35, h=170, w=64, act='moderate', mode='maintain', veg=True, likes=r'сыр|овощ|паст|хумус|гриб|творог|каш|салат|тыкв|чечевиц|фасол|лазань|сырник|моцарелл', dislikes=r'хлебц|чипс'),
  'B6-cafe-goer': dict(sex='m', age=45, h=178, w=88, act='moderate', mode='lose', veg=False, likes=r'бургер|паст|салат|суп|куриц|боул|сырник|омлет|цезар|стейк|рыб', dislikes=r'печень|язык|холодец|тофу'),
  'B7-home-assembly': dict(sex='f', age=40, h=168, w=72, act='moderate', mode='lose', veg=False, likes=r'яйц|омлет|сыр|помидор|огур|куриц|гречк|творог|йогурт|хлеб|яблок|салат', dislikes=r'десерт|торт|пирожн|сладк'),
  'B8-no-azbuka': dict(sex='m', age=52, h=175, w=86, act='moderate', mode='maintain', veg=False, likes=r'голубц|тефтел|курин|куриц|картоф|гречк|каш|кефир|банан|яйц|омлет|макарон|сыр', dislikes=r'авокадо|киноа|хумус|тофу|суши'),
}
PAL = {'low': 1.4, 'moderate': 1.6, 'high': 1.75, 'very_high': 1.9}

def need(p):
  # Harris–Benedict (Roza & Shizgal 1984) — другая формула, чем в приложении (Миффлин — Сан Жеор)
  w, h, a = p['w'], p['h'], p['age']
  bmr = 88.362 + 13.397 * w + 4.799 * h - 5.677 * a if p['sex'] == 'm' else 447.593 + 9.247 * w + 3.098 * h - 4.330 * a
  tee = bmr * PAL[p['act']]
  kcal = tee * (0.85 if p['mode'] == 'lose' else 1.0)
  bmi = w / (h / 100) ** 2
  ideal = 22 * (h / 100) ** 2
  ref = ideal + 0.25 * (w - ideal) if bmi > 30 else w  # скорректированный вес при ожирении
  lo, hi = (1.4, 1.8) if p['act'] == 'very_high' else (1.0, 1.4) if p['mode'] == 'lose' else (0.8, 1.2)
  if p['age'] >= 65: lo, hi = max(lo, 1.0), max(hi, 1.2)
  return dict(kcal=round(kcal), tee=round(tee), bmi=round(bmi, 1), protLo=round(ref * lo), protHi=round(ref * hi), fiber=25 if p['sex'] == 'f' else 30)

NEED = {k: need(v) for k, v in PERS.items()}

# ---------- своя классификация ----------
def low(s): return s.lower().replace('ё', 'е')
MEAT = r'куриц|курин|цыпл|индейк|говяд|телят|свин|бекон|ветчин|колбас|сосиск|мяс|утк|утин|кролик|баран|ягнен|оленин|печень|язык|котлет|биточ|бефстроган|плов|пельмен|фрикадел|тефтел|гуляш|шашлык|кебаб|бургер|наггетс|пастрами|ростбиф|прошутто|салями|хамон|шаверм|чахохбил|голубц.*(олен|мяс)|болоньез|митбол|карбонар|чихиртм|стир-фрай'
FISH = r'рыб|лосос|семг|сёмг|треск|тунц|тунец|форел|скумбр|сельд(?!ере)|кревет|краб|кальмар|мидии|осьмин|гребеш|нерк|кижуч|горбуш|судак|окун|камбал|корюшк|сибас|дорад|лакедр|желтохвост|икр|анчоус|угор|суши|ролл|минта|палтус|хек|морепродукт|поке|уха|сайр'
HIDDEN_ANIMAL = r'бульон|желатин|холодец|заливн|цезар|пармезан|анчоус|вустер|соус бешамель с ветчин'
COMPLETE = r'гарнир|картоф|пюре|с рисом|рис |с гречк|гречк|булгур|киноа|перлов|полб|макарон|плов|паст[аы]|спагетти|фузилли|лазань|пельмен|равиол|вареник|ризотто|боул|рагу|жаркое|голубц|гратен|пицц|бургер|шаверм|буррито|лапш|удон|рамен|фунчоз|кускус|кус-кус|с хлебом|блинчики с|пирог|киш'
PROTVEG = r'с овощами|с брокколи|с капуст|с цукини|с кабачк|с фасолью стручк|с овощами гриль|стир-фрай|с салатом'
STARCH = r'^(гречк|рис|картоф|пюре|булгур|киноа|кускус|кус-кус|перлов|полб|чечевиц|макарон|паста|нут|фасоль(?! стручк)|пшен|ячнев|кукуруз)'
SWEET = r'торт|пирожн|десерт|чизкейк|тирамису|эклер|макарун|мусс|пудинг|джем|варень|сгущ|шоколад|конфет|печень[ея]|кекс|маффин|пончик|брауни|штрудел|медовик|наполеон|мороже|пломбир|зефир|пастил|мармелад|сладк|с вишней|с яблок|ягод|с клубник|с медом|карамел|гранол'

def cls(it):
  n = low(it['name']); r = it['role']
  if r == 'drink': return 'drink'
  if r == 'fruit': return 'fruit'
  if r in ('dessert', 'treat'): return 'dessert'
  if r == 'soup' or re.search(r'^(суп|борщ|щи|солянк|рассольник|уха|крем-суп|бульон)', n): return 'soup'
  if r == 'breakfast': return 'breakfast-sweet' if re.search(r'каш|сырник|запеканк|оладь|блинчики (с ябл|на топл|со сгущ|с творог|с ягод)|гранол|овсян|чиа|пудинг|панкейк', n) else 'breakfast-savory'
  if r == 'dairy': return 'dairy'
  if r == 'sandwich' or r == 'bread': return 'bread'
  if r == 'side' or re.search(STARCH, n): return 'starch' if re.search(r'гречк|рис|картоф|пюре|булгур|киноа|кус|перлов|полб|чечевиц|макарон|паст|нут|фасол|пшен|ячнев', n) else 'veg-side'
  if r == 'veg': return 'veg-side'
  if r == 'salad': return 'protein-salad' if re.search(MEAT + '|' + FISH + r'|яйц|сыр|фасол|нут', n) else 'veg-side'
  if r in ('meal', 'main'):
    if re.search(COMPLETE, n): return 'complete'
    if re.search(PROTVEG, n): return 'protein-veg'
    return 'complete' if r == 'meal' else 'protein-main'
  if r == 'snack': return 'snack'
  return r

def is_main(c): return c in ('complete', 'protein-main', 'protein-veg')

# Обычная порция на одного (г): нижняя граница «маловато», верхняя — «много для одного приёма»
PORTION = {'complete': (200, 420), 'protein-main': (80, 220), 'protein-veg': (150, 320), 'soup': (200, 400), 'starch': (80, 220), 'veg-side': (60, 250), 'protein-salad': (100, 250),
           'breakfast-sweet': (120, 300), 'breakfast-savory': (100, 280), 'dairy': (80, 250), 'fruit': (60, 250), 'dessert': (40, 150), 'bread': (40, 250), 'snack': (20, 120), 'drink': (100, 500)}

def meal_flags(items, meal, persona):
  """Флаги кулинарной уместности для набора. Возвращает список (код, вес, пояснение)."""
  f = []
  cs = [cls(i) for i in items]
  names = [low(i['name']) for i in items]
  kcal = sum(i['kcal'] or 0 for i in items)
  mains = [c for c in cs if is_main(c)]
  if len(mains) >= 2: f.append(('two-mains', 3, 'два основных блюда'))
  if 'complete' in cs and 'starch' in cs: f.append(('complete+starch', 2, 'к готовому блюду с гарниром ещё гарнир'))
  if cs.count('starch') >= 2: f.append(('two-starches', 2, 'два гарнира'))
  if cs.count('soup') >= 2: f.append(('two-soups', 3, 'два супа'))
  if 'complete' in cs and len(items) >= 3: f.append(('complete+2', 2, 'к самостоятельному блюду ещё две позиции'))
  if 'veg-side' in cs and any(c in ('complete', 'protein-veg') and re.search(r'овощ|брокколи|капуст|шпинат|цукини|кабач|салат', n) for n, c in zip(names, cs)): f.append(('veg-dish+veg-redundant', 1, 'к блюду с овощами ещё овощной гарнир'))
  if 'protein-veg' in cs and 'starch' in cs and 'veg-side' in cs: f.append(('plate+extra-veg', 1, 'рыба/мясо с овощами + крупа + ещё овощи'))
  if 'protein-salad' in cs and 'protein-main' in cs: f.append(('salad+main-protein', 1, 'белковый салат + белковое блюдо'))
  if 'soup' in cs and len(mains) >= 1 and len(items) >= 3: f.append(('soup+main+more', 2, 'суп, второе и ещё'))
  if len(items) >= 3 and meal in ('breakfast', 'snack'): f.append(('3-items-light-meal', 1, 'три позиции на завтрак/перекус'))
  sweet = [c in ('dessert', 'breakfast-sweet') or (c == 'dairy' and re.search(SWEET, n)) for c, n in zip(cs, names)]
  savory = [c in ('complete', 'protein-main', 'protein-veg', 'soup', 'protein-salad', 'breakfast-savory') or re.search(r'сельд|тартар|икр|соус|копчен', n) for c, n in zip(cs, names)]
  if any(sweet) and any(savory): f.append(('sweet+savory', 3, 'сладкое и солёное в одном приёме'))
  if meal == 'breakfast' and any(c == 'veg-side' and (i['grams'] or 0) >= 150 and not re.search(r'огур|помид|томат|черри|перец', n) for c, n, i in zip(cs, names, items)): f.append(('heavy-veg-breakfast', 2, 'тушёные/запечённые овощи или салат большой порцией на завтрак'))
  if meal == 'breakfast' and any(re.search(r'сельд|тартар|корейск|винегрет|борщ|суп|рулет из лосос', n) for n in names): f.append(('odd-breakfast', 2, 'необычно для завтрака'))
  if meal == 'snack' and any(re.search(r'сельд|тартар|сосиск|котлет|филе|стейк|рыб', n) for n in names): f.append(('meal-food-as-snack', 2, 'блюдо или закуска к столу вместо перекуса'))
  if meal == 'snack' and any(c in ('complete', 'soup') for c in cs): f.append(('main-as-snack', 2, 'основное блюдо на перекус'))
  if meal in ('lunch', 'dinner') and cs and all(c in ('fruit', 'dairy', 'dessert', 'snack', 'drink') for c in cs): f.append(('snack-as-meal', 2, 'перекус вместо обеда/ужина'))
  for c, i in zip(cs, items):
    lo_, hi_ = PORTION.get(c, (0, 9999)); g = i['grams'] or 0
    if re.search(r'2 шт|целик|тушк', low(i['name'])) and c in ('protein-main', 'protein-veg'): hi_ = 350  # целая рыба с костью
    if g > hi_ * 1.15: f.append(('portion-large', 2 if g > hi_ * 1.5 else 1, f"{i['name'].split(',')[0]} {g} г (обычно до {hi_} г)"))
  nd = NEED[persona]['kcal']
  share = {'breakfast': .30, 'lunch': .40, 'dinner': .40, 'snack': .15}[meal]
  if kcal > nd * share * 1.35: f.append(('meal-kcal-large', 2, f'{round(kcal)} ккал при обычной доле ~{round(nd * share)}'))
  if meal != 'snack' and kcal < nd * share * 0.4 and kcal > 0: f.append(('meal-kcal-small', 1, f'{round(kcal)} ккал — мало для {meal}'))
  prot = sum(i['protein'] or 0 for i in items)
  if meal != 'snack' and kcal and prot * 4 / kcal > 0.45: f.append(('protein-dense', 1, f'белок {round(prot)} г = {round(prot*4/kcal*100)} % ккал'))
  if prot > 60: f.append(('protein-heavy', 2, f'{round(prot)} г белка в одном приёме'))
  if PERS[persona]['veg']:
    for i in items:
      n = low(i['name'])
      if re.search(MEAT, n) or re.search(FISH, n): f.append(('veg-violation', 10, f"мясо/рыба: {i['name']}"))
      elif re.search(HIDDEN_ANIMAL, n): f.append(('veg-maybe', 3, f"возможен животный компонент: {i['name']}"))
  return f

def weight(fl): return sum(w for _, w, _ in fl)

rows = []  # плоская таблица для CSV
evals = []  # подробности по приёмам
for dr in D:
  pid, var = dr['persona'], dr['variant']
  for m in dr['meals']:
    base = dict(persona=pid, variant=var, day=dr['day'], date=dr['date'], meal=m['meal'], time=m.get('time'), kind=m.get('kind'), source=m.get('source'))
    if m['kind'] == 'skipped':
      rows.append({**base, 'role': 'skipped'}); continue
    shown = m.get('shown') or []
    for k, v in enumerate(shown):
      fl = meal_flags(v['items'], m['meal'], pid)
      rows.append({**base, 'role': 'shown-first' if v['first'] else 'shown', 'tier': v['tier'], 'items': ' + '.join(f"{i['name']} — {i['portion']}" for i in v['items']),
        'grams': ' + '.join(str(i['grams']) for i in v['items']), 'kcal': v['kcal'], 'protein': v['protein'], 'fat': v['fat'], 'carbs': v['carbs'], 'fiber_known': v['fiber'], 'fiber_partial': v['fiberPartial'],
        'fiber_app_estimate': round(sum(i['fiberEstimate'] or 0 for i in v['items']), 1), 'to_buy': '; '.join(i['name'] for i in v['items'] if i['id'] in v['toBuy']),
        'to_buy_cost_rub': sum((i['price'] or 0) * max(1, math.ceil(i['grams'] / i['packageWeight'] - 1e-6)) for i in v['items'] if i['id'] in v['toBuy']),
        'from_home': '; '.join(i['name'] for i in v['items'] if i['id'] in v['fromFridge']), 'optional': (v.get('optional') or {}).get('text', ''),
        'reasons': ' | '.join(v['reasons']), 'warnings': ' | '.join(v['warnings']), 'oracle_flags': '; '.join(c for c, _, _ in fl), 'oracle_weight': weight(fl),
        'accepted': m['decision'].get('choice', {}).get('i') == k if isinstance(m['decision'].get('choice'), dict) else False})
      evals.append(dict(**base, k=k, first=v['first'], v=v, flags=fl, w=weight(fl), m=m))
    e = m.get('eaten') or []
    rows.append({**base, 'role': 'eaten', 'items': ' + '.join(f"{i['name']} — {i['grams']} г" for i in e), 'kcal': round(sum(i['kcal'] or 0 for i in e)), 'protein': round(sum(i['protein'] or 0 for i in e), 1),
      'decision': json.dumps(m['decision'], ensure_ascii=False), 'purchases': '; '.join(f"{p['name']} ×{p.get('packs') or ''} {p.get('cost') or ''}" for p in m.get('purchases', [])),
      'usual_offer': ' + '.join(i['name'] for i in (m.get('usualOffer') or {}).get('items', []))})

# ---------- метрики ----------
def mean(a): return round(sum(a) / len(a), 3) if a else None
M = collections.OrderedDict()
by = collections.defaultdict(list)
for e in evals: by[(e['persona'], e['variant'])].append(e)
persona_summary = []
VARS = sorted({x['variant'] for x in D}, key=lambda v: ['new', 'established', 'legacy'].index(v) if v in ('new', 'established', 'legacy') else 9)
def frac(a, b): return f"{a}/{b}"
for pid in PERS:
  for var in VARS:
    dd = [x for x in D if x['persona'] == pid and x['variant'] == var]
    meals = [m for x in dd for m in x['meals'] if m['kind'] != 'skipped']
    ev = by[(pid, var)]
    firsts = [e for e in ev if e['first']]
    acc_app = [m for m in meals if m['source'] in ('app', 'venue-app', 'assembly', 'dish')]
    engine_meals = [m for m in meals if m['kind'] in ('engine', 'venue')]
    accepted_engine = [m for m in engine_meals if isinstance(m['decision'].get('choice'), dict) and m['decision']['choice'].get('i', -1) >= 0]
    rej = collections.Counter()
    for m in engine_meals:
      c = m['decision'].get('choice')
      if isinstance(c, dict) and c.get('i', -1) < 0:
        for r in c['why'].replace('rejected: ', '').split(','): rej[r] += 1
    likes, dislikes = PERS[pid]['likes'], PERS[pid]['dislikes']
    first_like = mean([1 if any(re.search(likes, low(i['name'])) for i in e['v']['items']) else 0 for e in firsts])
    first_dislike = mean([1 if any(re.search(dislikes, low(i['name'])) for i in e['v']['items']) else 0 for e in firsts])
    flagged_first = mean([1 if e['w'] >= 2 else 0 for e in firsts])
    # Разнообразие по съеденному
    eaten_ids = [i['id'] or i['name'] for m in meals for i in m.get('eaten') or []]
    eaten_main = [(x['day'], i['name']) for x in dd for m in x['meals'] if m['kind'] != 'skipped' for i in (m.get('eaten') or []) if i['id']]
    stems = collections.Counter(low(n).split(',')[0].split(' «')[0] for _, n in eaten_main)
    repeats = sum(c - 1 for c in stems.values() if c > 1)
    # Повтор того же продукта на следующий день
    perday = collections.defaultdict(set)
    for d_, n in eaten_main: perday[d_].add(n)
    consec = sum(len(perday[d_] & perday.get(d_ - 1, set())) for d_ in perday)
    # Показанное: повтор первого варианта (тот же продукт в первом варианте два дня подряд)
    fp = collections.defaultdict(set)
    for e in firsts: fp[e['day']].update(i['name'] for i in e['v']['items'] if i['role'] not in ('fruit', 'veg'))
    shown_consec = sum(len(fp[d_] & fp.get(d_ - 1, set())) for d_ in fp)
    combos = collections.Counter(tuple(sorted(i['name'] for i in e['v']['items'])) for e in ev)
    rep_combos = {' + '.join(k): c for k, c in combos.items() if c >= 3}
    # Питание по дням (съеденное)
    nd = NEED[pid]
    kc = [x['totals']['kcal'] for x in dd]; pr = [x['totals']['protein'] for x in dd]
    # оценка клетчатки: известная по карточкам + оценка приложения для неизвестной (видно, что известная почти всегда пустая)
    fib_known = [x['totals']['fiberKnown'] for x in dd]
    purchases = [p for m in meals for p in m.get('purchases', [])]
    cost = sum((p.get('cost') or 0) for p in purchases)
    cost_unknown = sum(1 for p in purchases if p.get('cost') is None and not p.get('store') == 'own-shop')
    waste = [w for x in dd for w in x['waste']]
    fridge_end = dd[-1]['fridgeEnd'] if dd else []
    azb_first = mean([1 if any(i['store'] == 'azbuka' and i['id'] in e['v']['toBuy'] for i in e['v']['items']) else 0 for e in firsts])
    uses_home_first = mean([1 if e['v']['fromFridge'] else 0 for e in firsts])
    unsafe_app = [l for m in meals if m['source'] in ('app', 'venue-app', 'assembly', 'usual') for l in (m.get('lots') or []) if (l['role'] == 'dairy' and l['opened'] and (l['openedDays'] or 0) > 5 and not l['expiresAt']) or (l['role'] in ('meal', 'main', 'salad', 'soup', 'side', 'sandwich') and (l['ageDays'] or 0) > 4 and l['expiresApprox'])]
    unsafe = [l for m in meals for l in (m.get('lots') or []) if (l['role'] == 'dairy' and l['opened'] and (l['openedDays'] or 0) > 5 and not l['expiresAt']) or (l['role'] in ('meal', 'main', 'salad', 'soup', 'side', 'sandwich') and (l['ageDays'] or 0) > 4 and l['expiresApprox'])]
    usual = [m['usualOffer'] for m in meals if m.get('usualOffer')]
    usual_weak = [u for u in usual if u['daysSeen30'] < 3 or all(p in ('app', 'usual-copy') for p in u['provenance'])]
    usual_forgot = [u for u in usual if u['forgotten']]
    usual_app_only = [u for u in usual if u['provenance'] and all(p in ('app', 'usual-copy') for p in u['provenance'])]
    usual_lt3 = [u for u in usual if u['daysSeen30'] < 3]
    usual_not_deducted = [m for m in meals if m.get('usualNotDeducted')]
    app_unsafe = [l for m in meals for l in (m.get('lots') or []) if l.get('safety') not in (None, 'ok') and m['source'] in ('app', 'venue-app', 'assembly')]
    # Воронка: сгенерировано (все варианты) → показано первым → принято → записано
    gen = len(ev); shown_first = len(firsts)
    logged_rec = [m for m in meals if m['source'] in ('app', 'venue-app', 'assembly') and m.get('eaten')]
    funnel = dict(generated_variants=gen, displayed_first=shown_first, requests=len(engine_meals), accepted=len(accepted_engine), logged_meals_from_recommendations=len(logged_rec),
                  logged_entries_origin=dict(collections.Counter((i.get('origin') or 'none') for m in meals for i in (m.get('eaten') or []))))
    veg_viol = [e for e in ev if any(c == 'veg-violation' for c, _, _ in e['flags'])]
    s = dict(persona=pid, variant=var, days=len(dd), meals_eaten=len(meals), engine_or_venue_requests=len(engine_meals), accepted_from_suggestions=len(accepted_engine),
      acceptance_rate=round(len(accepted_engine) / len(engine_meals), 2) if engine_meals else None, rejection_reasons=dict(rej),
      first_variant_has_liked=first_like, first_variant_has_disliked=first_dislike, first_variant_flagged=flagged_first,
      oracle_flags_first=dict(collections.Counter(c for e in firsts for c, _, _ in e['flags'])),
      distinct_products_eaten=len(set(eaten_ids)), product_repeats_7d=repeats, same_product_next_day=consec, first_variant_same_product_next_day=shown_consec, repeated_shown_combos=rep_combos,
      kcal_mean=round(mean(kc)) if kc else None, kcal_need_oracle=nd['kcal'], app_kcal_target=None, protein_mean=round(mean(pr)) if pr else None, protein_need_oracle=f"{nd['protLo']}–{nd['protHi']}",
      fiber_known_mean=mean(fib_known), purchases=len(purchases), spend_rub_known=round(cost), purchases_price_unknown=cost_unknown,
      waste_items=len(waste), waste_g=sum(w['grams'] for w in waste), waste_rub_known=sum(w['cost'] or 0 for w in waste), fridge_end_items=len(fridge_end),
      first_needs_azbuka=azb_first, first_uses_home=uses_home_first, unsafe_lots_eaten=len(unsafe), unsafe_lots_eaten_via_app=len(unsafe_app), usual_offers=len(usual), usual_offers_weak_evidence=len(usual_weak), usual_offers_forgotten=len(usual_forgot),
      usual_taken=sum(1 for m in meals if m['kind'] == 'usual'), veg_violations_shown=len(veg_viol),
      usual_offers_app_only=len(usual_app_only), usual_offers_lt3_days=len(usual_lt3), usual_taken_not_deducted=len(usual_not_deducted), unsafe_lots_by_app_rule_eaten=len(app_unsafe), funnel=funnel,
      denominators=dict(acceptance=frac(len(accepted_engine), len(engine_meals)), first_liked=frac(sum(1 for e in firsts if any(re.search(likes, low(i['name'])) for i in e['v']['items'])), len(firsts)),
        first_flagged=frac(sum(1 for e in firsts if e['w'] >= 2), len(firsts)), first_needs_azbuka=frac(sum(1 for e in firsts if any(i['store'] == 'azbuka' and i['id'] in e['v']['toBuy'] for i in e['v']['items'])), len(firsts)),
        first_uses_home=frac(sum(1 for e in firsts if e['v']['fromFridge']), len(firsts)), usual_weak=frac(len(usual_weak), len(usual))))
    persona_summary.append(s)

# цели приложения
for s in persona_summary:
  for x in P:
    pass
json.dump(persona_summary, open(f'{out}/persona-summary.json', 'w'), ensure_ascii=False, indent=1)

# CSV
keys = ['persona', 'variant', 'day', 'date', 'meal', 'time', 'kind', 'source', 'role', 'tier', 'items', 'grams', 'kcal', 'protein', 'fat', 'carbs', 'fiber_known', 'fiber_partial', 'fiber_app_estimate', 'to_buy', 'to_buy_cost_rub', 'from_home', 'optional', 'reasons', 'warnings', 'oracle_flags', 'oracle_weight', 'accepted', 'decision', 'purchases', 'usual_offer']
with open(f'{out}/meals.csv', 'w', newline='') as fh:
  w = csv.DictWriter(fh, fieldnames=keys, extrasaction='ignore'); w.writeheader(); [w.writerow(r) for r in rows]

# Общие метрики по всем показанным вариантам
allfirst = [e for e in evals if e['first']]
M['shown_variants'] = len(evals); M['first_variants'] = len(allfirst)
M['flag_counts_all_shown'] = dict(collections.Counter(c for e in evals for c, _, _ in e['flags']).most_common())
M['flag_counts_first'] = dict(collections.Counter(c for e in allfirst for c, _, _ in e['flags']).most_common())
M['first_flagged_w2_share'] = mean([1 if e['w'] >= 2 else 0 for e in allfirst])
for v_ in VARS:
  xs = [1 if e['w'] >= 2 else 0 for e in allfirst if e['variant'] == v_]
  M[f'first_flagged_w2_{v_}'] = mean(xs); M[f'first_flagged_w2_{v_}_n'] = frac(sum(xs), len(xs))
M['first_flagged_w2_n'] = frac(sum(1 for e in allfirst if e['w'] >= 2), len(allfirst))
M['items_per_first_variant'] = dict(collections.Counter(len(e['v']['items']) for e in allfirst))
M['first_day1_new_flagged'] = mean([1 if e['w'] >= 2 else 0 for e in allfirst if e['variant'] == 'new' and e['day'] == 1])
json.dump(M, open(f'{out}/metrics.json', 'w'), ensure_ascii=False, indent=1)

# Кандидаты в худшие: по весу флагов, по одному на (персона, набор)
seen = set(); cands = []
for e in sorted(evals, key=lambda e: (-e['w'], not e['first'])):
  key = tuple(sorted(i['name'] for i in e['v']['items']))
  if key in seen or e['w'] < 2: continue
  seen.add(key)
  cands.append(dict(persona=e['persona'], variant=e['variant'], day=e['day'], meal=e['meal'], first=e['first'], tier=e['v']['tier'], kcal=e['v']['kcal'], protein=e['v']['protein'],
    items=[f"{i['name']} — {i['portion']} ({i['grams']} г, {i['kcal']} ккал)" for i in e['v']['items']], reasons=e['v']['reasons'], flags=[f'{c}: {t}' for c, _, t in e['flags']], weight=e['w'], situation=e['m'].get('situation')))
json.dump(cands, open(f'{out}/weakest-candidates.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(M, ensure_ascii=False, indent=1)[:3000])
for s in persona_summary: print(json.dumps(s, ensure_ascii=False))
print('candidates', len(cands))

# ---------- цели приложения (повтор suggestTargets, только для сравнения) и размер приёмов ----------
APP_ACT = {'low': 1.2, 'moderate': 1.375, 'high': 1.55, 'very_high': 1.725}
def app_targets(p):
  b = 10 * p['w'] + 6.25 * p['h'] - 5 * p['age'] + (5 if p['sex'] == 'm' else -161)
  tdee = b * APP_ACT[p['act']]
  floor = 1600 if p['sex'] == 'm' else 1300
  kcal = round(tdee / 50) * 50 if p['mode'] == 'maintain' else max(floor, round(tdee * 0.82 / 50) * 50)
  gw = p['w'] if p['mode'] == 'maintain' else {'B1-ready-lose': 92, 'B6-cafe-goer': 82, 'B7-home-assembly': 66}.get(p.get('id'), p['w'])
  ref = min(p['w'], max(gw, p['w'] * 0.8))
  return dict(kcal=kcal, protMin=round(ref * 1.6 / 5) * 5, protMax=round(ref * 1.9 / 5) * 5)
SHARE = {'breakfast': .25, 'lunch': .35, 'dinner': .30, 'snack': .10}
targets = {}
for pid, p in PERS.items():
  t = app_targets({**p, 'id': pid}); targets[pid] = t
for s in persona_summary:
  t = targets[s['persona']]; s['app_kcal_target'] = t['kcal']; s['app_protein_target'] = f"{t['protMin']}–{t['protMax']}"
  ev = [e for e in evals if e['persona'] == s['persona'] and e['variant'] == s['variant'] and e['first'] and e['m'].get('kind') == 'engine']
  s['first_kcal_vs_app_meal_share'] = mean([e['v']['kcal'] / (t['kcal'] * SHARE[e['meal']]) for e in ev])
  s['first_protein_g_mean'] = mean([e['v']['protein'] for e in ev])
plan_summary = []
for pl in P:
  pid = pl['persona']; t = targets[pid]
  dk = [sum(i['kcal'] or 0 for m in d['meals'] for i in m['items']) for d in pl['days']]
  dp = [sum(i['protein'] or 0 for m in d['meals'] for i in m['items']) for d in pl['days']]
  names = [i['name'] for d in pl['days'] for m in d['meals'] for i in m['items']]
  c = collections.Counter(names)
  shop = pl['shopping']
  plan_summary.append(dict(persona=pid, variant=pl['variant'], problems=pl['problems'], kcal_per_day=[round(x) for x in dk], app_target=t['kcal'], oracle_need=NEED[pid]['kcal'], protein_per_day=[round(x) for x in dp], app_protein=f"{t['protMin']}–{t['protMax']}",
    oracle_protein=f"{NEED[pid]['protLo']}–{NEED[pid]['protHi']}", distinct_items=len(c), repeated_3plus={k: v for k, v in c.items() if v >= 3}, shopping_lines=len(shop), packs=sum(l['packs'] for l in shop),
    cost_known_rub=sum(l['cost'] or 0 for l in shop), lines_price_unknown=sum(1 for l in shop if l['packs'] and l['price'] is None), azbuka_lines=sum(1 for l in shop if l['store'] == 'azbuka' and l['packs']), venue_items_in_plan=sum(1 for d in pl['days'] for m in d['meals'] for i in m['items'] if i['store'] not in ('azbuka', 'generic', 'reference', 'user')), reference_items_in_plan=sum(1 for d in pl['days'] for m in d['meals'] for i in m['items'] if i['store'] == 'reference'), reference_lines=sum(1 for l in shop if l['store'] == 'reference')))
json.dump(plan_summary, open(f'{out}/plan-summary.json', 'w'), ensure_ascii=False, indent=1)
json.dump(persona_summary, open(f'{out}/persona-summary.json', 'w'), ensure_ascii=False, indent=1)
for x in plan_summary: print(json.dumps(x, ensure_ascii=False))
for s in persona_summary: print(s['persona'], s['variant'], 'first/meal-share', s['first_kcal_vs_app_meal_share'], 'prot', s['first_protein_g_mean'])

# ---------- рационы на неделю: те же проверки ----------
plan_flags = collections.Counter(); plan_examples = []
for pl in P:
  for d in pl['days']:
    for m in d['meals']:
      for i in m['items']:
        if i['id'] not in ROLE: ROLE_MISSING.add(i['id'])
      fl = meal_flags([{**i, 'role': i.get('role') or ROLE.get(i['id'], 'meal'), 'fat': None} for i in m['items']], m['meal'], pl['persona'])
      for c, _, _ in fl: plan_flags[c] += 1
      if weight(fl) >= 3: plan_examples.append(dict(persona=pl['persona'], variant=pl['variant'], date=d['date'], meal=m['meal'], items=[f"{i['name']} — {i['portion']}" for i in m['items']], kcal=round(sum(i['kcal'] or 0 for i in m['items'])), flags=[t for _, _, t in fl]))
json.dump(dict(flags=dict(plan_flags.most_common()), role_unknown_items=len(ROLE_MISSING), meals=sum(len(d['meals']) for pl in P for d in pl['days']), examples=plan_examples), open(f'{out}/plan-flags.json', 'w'), ensure_ascii=False, indent=1)
print('PLAN FLAGS', dict(plan_flags.most_common()), len(plan_examples))
