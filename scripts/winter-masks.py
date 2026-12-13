"""Маски непрозрачности зимних картинок (сетка), чтобы раскладка не клала их на текст и кнопки.
Запуск: python3 scripts/winter-masks.py > src/winter/masks.ts"""
from PIL import Image
import os
ART = os.path.join(os.path.dirname(__file__), '..', 'src', 'winter', 'art')
COLS = {'fir-branch': 49, 'bullfinch': 26, 'snowman': 22, 'squirrel': 23}
print('// Сгенерировано scripts/winter-masks.py — не править руками.')
print('/** Сетка непрозрачности: строки, «1» — в клетке есть видимый рисунок (альфа > 48). */')
print('export const MASKS: Record<string, { w: number; h: number; rows: string[] }> = {')
for name, cols in COLS.items():
    im = Image.open(os.path.join(ART, name + '.webp')).convert('RGBA')
    w, h = im.size
    a = im.getchannel('A').load()
    rows = max(1, round(cols * h / w))
    out = []
    for r in range(rows):
        line = ''
        for c in range(cols):
            x0, x1 = int(c * w / cols), int((c + 1) * w / cols)
            y0, y1 = int(r * h / rows), int((r + 1) * h / rows)
            line += '1' if any(a[x, y] > 48 for x in range(x0, x1) for y in range(y0, y1)) else '0'
        out.append(line)
    print(f"  '{name}': {{ w: {w}, h: {h}, rows: [")
    for l in out:
        print(f"    '{l}',")
    print('  ] },')
print('};')
