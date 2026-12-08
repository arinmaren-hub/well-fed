# Проверка единиц КБЖУ: значения должны быть на 100 г (мл), а вес упаковки — совпадать с названием.
# Запуск: python3 scripts/audit-nutrition-units.py [начальный индекс]
import json,re,sys,statistics as st
ps=json.load(open('src/data/stores/azbuka.json'))['products']
start=int(sys.argv[1]) if len(sys.argv)>1 else 0
bycat={}
for p in ps: bycat.setdefault(p['category'],[]).append(p['per100']['kcal'])
med={c:st.median(v) for c,v in bycat.items()}
for i,p in enumerate(ps[start:],start):
  n=p['per100']; k=n['kcal']; issues=[]
  P,F,C=(n['protein'] or 0),(n['fat'] or 0),(n['carbs'] or 0); calc=P*4+F*9+C*4
  if abs(calc-k)>max(15,0.15*k): issues.append(f'Атуотер {calc:.0f}≠{k}')
  if P+F+C>100.5: issues.append('БЖУ>100 г на 100 г')
  if k>900: issues.append('ккал>900 на 100 г')
  m=re.search(r'(\d+(?:[.,]\d+)?)\s*(кг|г|мл|л)(?![а-яё])',p['name'])
  if m:
    w=float(m.group(1).replace(',','.'))*(1000 if m.group(2) in('кг','л') else 1)
    if abs(w-p['packageWeight'])>1: issues.append(f'вес в названии {w:g}≠{p["packageWeight"]}')
  # порционные значения, выданные за 100 г: подозрительно, если «на 100 г» почти как «на упаковку» мелкой порции
  if k>2.2*med[p['category']] or k<0.3*med[p['category']]: issues.append(f'выброс к медиане «{p["category"]}» {med[p["category"]]:.0f}')
  if issues: print(p['id'],p['packageWeight'],k,'|','; '.join(issues),'|',p['name'][:60])
