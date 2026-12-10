"""Загрузка исходных наборов для общего справочника (сторона разработчика, в приложение не попадает).

Наборы скачиваются командой `python3 scripts/reference-foods/build.py fetch` в каталог кэша
(по умолчанию ~/.cache/well-fed-reference, можно задать WF_REF_CACHE). Контрольные суммы
фиксированы в SOURCES: другой файл — сборка останавливается, чтобы выпуск был воспроизводимым.
"""
from __future__ import annotations

import hashlib
import json
import os
import urllib.request
import zipfile
from pathlib import Path

CACHE = Path(os.environ.get('WF_REF_CACHE', Path.home() / '.cache' / 'well-fed-reference'))

FDC = 'https://fdc.nal.usda.gov/fdc-datasets/'
SOURCES = {
    'sr': {
        'dataset': 'USDA FDC SR Legacy', 'version': '2018-04',
        'url': FDC + 'FoodData_Central_sr_legacy_food_json_2018-04.zip',
        'sha256': '0fe8ae486a2c8eb42cb96413f058deb51863a46c8fb8eeb4b1fb45006dd338ef',
    },
    'fnd': {
        'dataset': 'USDA FDC Foundation', 'version': '2026-10-29',
        'url': FDC + 'FoodData_Central_foundation_food_json_2026-10-29.zip',
        'sha256': 'dd414cc9f1a132626bad354ef6655972c78b44aff14f16114dc899708663c579',
    },
    'fndds': {
        'dataset': 'USDA FDC FNDDS', 'version': '2021-2023',
        'url': FDC + 'FoodData_Central_survey_food_json_2024-10-31.zip',
        'sha256': 'dfb06ae7ddc397ccd570b91c14b75438ab2ba39f64f22d321f61d4a52a77f3eb',
    },
    'cofid': {
        'dataset': 'UK CoFID', 'version': '2021',
        'url': 'https://assets.publishing.service.gov.uk/media/60538b91e90e07527df82ae4/McCance_Widdowsons_Composition_of_Foods_Integrated_Dataset_2021..xlsx',
        'sha256': '436e9445ef2adb2a75f3d7edd51302de3adad25385f9795fc94ba58bd030e97d',
    },
}

ATTRIBUTION = [
    {
        'dataset': 'USDA FoodData Central (SR Legacy 2018-04, Foundation Foods 2026-10, FNDDS 2021-2023)',
        'license': 'CC0 1.0 Universal (public domain)',
        'citation': 'U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. fdc.nal.usda.gov',
        'url': 'https://fdc.nal.usda.gov/',
    },
    {
        'dataset': "McCance and Widdowson's Composition of Foods Integrated Dataset (CoFID) 2021",
        'license': 'Open Government Licence v3.0',
        'citation': "Public Health England (2021). McCance and Widdowson's The Composition of Foods Integrated Dataset 2021. Contains public sector information licensed under the Open Government Licence v3.0.",
        'url': 'https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid',
    },
]


def _path(key: str) -> Path:
    return CACHE / Path(SOURCES[key]['url']).name


def fetch() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    for key, s in SOURCES.items():
        p = _path(key)
        if not p.exists():
            print('скачиваю', s['url'])
            urllib.request.urlretrieve(s['url'], p)
        verify(key)
    print('исходники в', CACHE)


def verify(key: str) -> Path:
    p = _path(key)
    if not p.exists():
        raise SystemExit(f'нет {p}: сначала `build.py fetch`')
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    if h != SOURCES[key]['sha256']:
        raise SystemExit(f'{p.name}: sha256 {h} не совпадает с зафиксированной; обнови SOURCES осознанно')
    return p


# Номера нутриентов FDC
N_KCAL, N_KCAL_ATW_SPEC, N_KCAL_ATW_GEN = '208', '958', '957'
N_PROT, N_FAT, N_CARB, N_FIBER = '203', '204', '205', '291'


def load_fdc(key: str) -> dict[str, dict]:
    """fdcId -> {'desc', 'nut': {номер: значение}, 'portions': [(подпись, граммы на 1)], 'cat'}"""
    p = verify(key)
    with zipfile.ZipFile(p) as z:
        name = [n for n in z.namelist() if n.endswith('.json')][0]
        raw = json.loads(z.read(name))
    foods = next(iter(raw.values()))
    out: dict[str, dict] = {}
    for f in foods:
        nut = {}
        for n in f.get('foodNutrients', []):
            num = n.get('nutrient', {}).get('number')
            if num and n.get('amount') is not None:
                nut[num] = n['amount']
        portions = []
        for pr in f.get('foodPortions', []):
            mu = (pr.get('measureUnit') or {}).get('name') or ''
            mu = '' if mu in ('undetermined', 'unknown') else mu
            amount = pr.get('amount') or pr.get('value') or 1
            if pr.get('portionDescription'):  # FNDDS: в modifier — код, подпись — в portionDescription
                label = pr['portionDescription']
            else:
                label = ' '.join(x for x in [str(amount).removesuffix('.0'), mu, pr.get('modifier') or ''] if x).strip()
            if pr.get('gramWeight'):
                portions.append((label, pr['gramWeight'] / (amount or 1), pr['gramWeight']))
        cat = f.get('foodCategory') or {}
        out[str(f['fdcId'])] = {
            'desc': f['description'], 'nut': nut, 'portions': portions,
            'cat': cat.get('description') if isinstance(cat, dict) else str(cat),
        }
    return out


def load_cofid() -> dict[str, dict]:
    """Код CoFID -> {'desc', 'edible', 'prot','fat','carb','kcal','fiber_aoac'} (строки как в таблице: 'N', 'Tr', число)."""
    import openpyxl
    wb = openpyxl.load_workbook(verify('cofid'), read_only=True)
    out: dict[str, dict] = {}
    for r in list(wb['1.2 Factors'].iter_rows(values_only=True))[3:]:
        if r[0]:
            out[r[0]] = {'desc': r[1], 'edible': r[7]}
    for r in list(wb['1.3 Proximates'].iter_rows(values_only=True))[3:]:
        if r[0] and r[0] in out:
            out[r[0]].update({'prot': r[9], 'fat': r[10], 'carb': r[11], 'kcal': r[12], 'fiber_aoac': r[25], 'nsp': r[24]})
    return out
