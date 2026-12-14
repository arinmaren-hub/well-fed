#!/usr/bin/env python3
"""Человекочитаемая выгрузка всех результатов симуляции: по файлу на персону и состояние (новый / 30 дней истории).
python3 audit/beta/export_md.py <days.json> <plans.json> <history.json> <persona-summary.json> <outdir>"""
import json, sys, collections, os

days_f, plans_f, hist_f, sum_f, out = sys.argv[1:6]
D = json.load(open(days_f)); P = json.load(open(plans_f)); H = json.load(open(hist_f)); S = json.load(open(sum_f))
os.makedirs(out, exist_ok=True)
MEAL = {'breakfast': 'Завтрак', 'lunch': 'Обед', 'snack': 'Перекус', 'dinner': 'Ужин'}
TIER = {'light': 'лёгкий', 'balanced': 'сбалансированный', 'hearty': 'сытный'}
VAR = {'new': 'новый пользователь, без истории', 'established': 'опытный пользователь, 30 дней истории', 'legacy': 'данные из старой версии: 30 дней истории без происхождения записей'}
SRC = {'app': 'принял подсказку приложения', 'own': 'подсказки не подошли — своё', 'usual': 'нажал «Как обычно»', 'venue-app': 'принял подборку заведения', 'venue-own': 'в заведении выбрал сам',
       'assembly': 'собрал по идее «Собрать»', 'dish': '«Моё блюдо»'}
def short(n): return n.replace('«Уже Готово»', '').replace('«Уже готово»', '').replace(' ,', ',').strip()
def rub(x): return '—' if x is None else f'{round(x)} ₽'

for pl in P:
  pid, var = pl['persona'], pl['variant']
  s = next(x for x in S if x['persona'] == pid and x['variant'] == var)
  L = [f'# {pid} — {VAR[var]}', '']
  L.append(f"Цель приложения: {s['app_kcal_target']} ккал, белок {s['app_protein_target']} г. Независимая оценка потребности (Харрис — Бенедикт, ВОЗ): {s['kcal_need_oracle']} ккал, белок {s['protein_need_oracle']} г.")
  h = next((x for x in H if x['persona'] == pid and x['variant'] == var), None)
  if h:
    st = h['stats']
    L.append(f"\nИстория за 30 дней до старта: принято подсказок {st['app']}, своих приёмов {st['own']}, «Как обычно» {st['usual']}, в заведениях по подборке {st['venueApp']} / сам {st['venueOwn']}, сборок {st['assembly']}, пропусков {st['skipped']}.")
    if h['habitsAtStart']: L.append('Привычки, которые приложение видит на старте: ' + '; '.join(f"{' + '.join(short(k) for k in x['keys'])} ({MEAL.get(x['meal'], x['meal'])}, {x['days']} дн.)" for x in h['habitsAtStart']))
    if h['favorites']: L.append('Избранное: ' + '; '.join(h['favorites']))
    if h['disliked']: L.append('«Не предлагать»: ' + '; '.join(h['disliked']))
    if h['forgotten']: L.append(f"За 2 дня до старта в «Памяти» нажато «Забыть» для {len(h['forgotten'][0]['keys'])} привычек обеда и ужина.")
  eaten_c = collections.Counter(); shown_c = collections.Counter(); combo_c = collections.Counter()
  for dr in [x for x in D if x['persona'] == pid and x['variant'] == var]:
    t = dr['totals']
    L.append(f"\n## День {dr['day']}, {dr['date']}\n")
    if dr['waste']: L.append('Утром выброшено просроченное: ' + '; '.join(f"{short(w['name'])} {w['grams']} г (срок {w['expiresAt']}{', примерный' if w['approx'] else ''})" for w in dr['waste']) + '\n')
    for m in dr['meals']:
      if m['kind'] == 'skipped': L.append(f"### {MEAL[m['meal']]} — пропущен\n"); continue
      sit = ' · «очень голоден»' if m.get('situation') == 'hungry' else ''
      kind = {'engine': 'подбор', 'venue': 'заведение', 'assembly': 'собрать дома', 'usual': '«Как обычно»'}.get(m['kind'], m['kind'])
      L.append(f"### {MEAL[m['meal']]}, {m['time']} · {kind}{sit}\n")
      u = m.get('usualOffer')
      if u:
        L.append(f"Карточка «Как обычно» ({'показана' if u['homeCardKind'] == 'repeat' else 'есть, но на главном другая карточка: ' + str(u['homeCardKind'])}): {', '.join(short(i['name']) for i in u['items'])} · {u['kcal']} ккал · основание: {u['daysSeen30']} дн. за 30, происхождение {', '.join(u['provenance'])}{' · ЗАБЫТАЯ привычка' if u['forgotten'] else ''}\n")
      if m.get('assemblyShown'):
        a = m['assemblyShown']
        for i in a['ideas']: L.append(f"Идея «Собрать»: {i['template']} — {', '.join(short(b['name']) + ' ' + str(b['grams']) + ' г' for b in i['base'])}{' (скоро испортится)' if i['soon'] else ''}")
        if a['dish']: L.append(f"«Моё блюдо» из того, что дома: {a['dish']['name']}")
        L.append('')
      for k, v in enumerate(m.get('shown') or []):
        mark = '**→ первым**' if v['first'] else f"вариант {k + 1}"
        L.append(f"- {mark} ({TIER.get(v['tier'], v['tier'])}): " + ' + '.join(f"{short(i['name'])} — {i['portion']}" for i in v['items']))
        fib = '—' if v['fiber'] is None else f"{v['fiber']} г{' (неполные данные)' if v['fiberPartial'] else ''}"
        L.append(f"  {v['kcal']} ккал · Б {v['protein']} · Ж {v['fat'] if v['fat'] is not None else '—'} · У {v['carbs'] if v['carbs'] is not None else '—'} · клетчатка по карточкам: {fib} (оценка приложения ≈{round(sum(i['fiberEstimate'] or 0 for i in v['items']), 1)} г)")
        buy = [i for i in v['items'] if i['id'] in v['toBuy']]
        if buy: L.append('  Купить: ' + '; '.join(f"{short(i['name'])} ({rub(i['price'])})" for i in buy))
        if v['fromFridge']: L.append('  Есть дома: ' + '; '.join(short(i['name']) for i in v['items'] if i['id'] in v['fromFridge']))
        if v['reasons']: L.append('  Почему: ' + '; '.join(v['reasons']))
        if v['warnings']: L.append('  Предупреждения: ' + '; '.join(v['warnings']))
        if v.get('optional'): L.append(f"  Дополнение: {v['optional']['text']}")
        for i in v['items']: shown_c[short(i['name'])] += 1
      if m['decision'].get('note'): L.append(f"  Примечание приложения: {m['decision']['note']}")
      dec = m['decision'].get('choice')
      why = ''
      if isinstance(dec, dict) and dec.get('i', -1) < 0: why = f" (подсказки отклонены: {dec['why'].replace('rejected: ', '').replace('needs-azbuka', 'нужно купить в «Азбуке»').replace('over-budget', 'дороже бюджета').replace('dislike', 'не любит').replace('not-appealing', 'не захотелось')})"
      L.append(f"\nСъедено — {SRC.get(m['source'], m['source'])}{why}: " + ' + '.join(f"{short(e['name'])} {e['grams']} г" for e in m['eaten']) + f" · {round(sum(e['kcal'] or 0 for e in m['eaten']))} ккал, Б {round(sum(e['protein'] or 0 for e in m['eaten']))} г")
      if m['decision'].get('explicitDislike'): L.append(f"Нажато «Не предлагать»: {m['decision']['explicitDislike']}")
      if m.get('purchases'): L.append('Куплено: ' + '; '.join(f"{short(p['name'])}{' ×' + str(p['packs']) if p.get('packs') else ''} {rub(p.get('cost'))}" for p in m['purchases']))
      if m.get('usualNotDeducted'): L.append('«Как обычно» записал еду, но не списал её из холодильника: ' + '; '.join(short(x['name']) for x in m['usualNotDeducted']))
      L.append('')
      for e in m['eaten']: eaten_c[short(e['name'])] += 1
      combo_c[' + '.join(sorted(short(e['name']) for e in m['eaten']))] += 1
    L.append(f"**Итог дня (записано):** {t['kcal']} ккал, белок {t['protein']} г, клетчатка по карточкам {t['fiberKnown']} г (без данных у {t['fiberUnknownEntries']} записей). Потрачено {dr['spent']} ₽ (цены известны не у всех товаров).\n")
    L.append('Дома в конце дня: ' + ('; '.join(f"{short(f['name'])} {f['grams']} г{' (открыто)' if f['opened'] else ''}{', до ' + f['expiresAt'] if f['expiresAt'] else ', срок не указан'}" for f in dr['fridgeEnd']) or 'ничего') + '\n')
  L.append('\n## Повторы за неделю\n')
  L.append('Съедено 2+ раза: ' + ('; '.join(f'{k} ×{v}' for k, v in eaten_c.most_common() if v >= 2) or 'нет'))
  L.append('\nПоказано 3+ раза: ' + ('; '.join(f'{k} ×{v}' for k, v in shown_c.most_common() if v >= 3) or 'нет'))
  L.append('\nОдин и тот же набор съеден 2+ раза: ' + ('; '.join(f'{k} ×{v}' for k, v in combo_c.most_common() if v >= 2) or 'нет'))
  L.append(f"\n## Рацион на неделю (Рацион → Неделя), построен утром первого дня\n")
  for d in pl['days']:
    L.append(f"**{d['date']}** — " + ' | '.join(f"{MEAL[m['meal']]}: " + ' + '.join(f"{short(i['name'])} — {i['portion']}" for i in m['items']) for m in d['meals']) + f" · {round(sum(i['kcal'] or 0 for m in d['meals'] for i in m['items']))} ккал, Б {round(sum(i['protein'] or 0 for m in d['meals'] for i in m['items']))} г\n")
  L.append(f"\n### Список покупок к рациону ({len([l for l in pl['shopping'] if l['packs']])} позиций)\n")
  tot = 0
  for l in pl['shopping']:
    if not l['packs']: continue
    tot += l['cost'] or 0
    L.append(f"- {short(l['name'])}: {l['natural'] or (str(l['packs']) + ' уп.')} · {rub(l['cost'])}")
  L.append(f"\nИтого по известным ценам: {round(tot)} ₽; без цены: {sum(1 for l in pl['shopping'] if l['packs'] and l['price'] is None)} позиций.")
  open(f'{out}/{pid}-{var}.md', 'w').write('\n'.join(L) + '\n')
print('ok')
