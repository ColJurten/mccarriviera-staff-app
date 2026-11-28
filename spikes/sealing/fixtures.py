"""Synthetic-only inputs; limits come from the US-006 schema, not a layout budget."""
import copy
import importlib.util
import json
import os
import sys
sys.dont_write_bytecode = True
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TEMPLATE = ROOT / 'docs/contract-template'
spec = importlib.util.spec_from_file_location('prototype', TEMPLATE / 'build.py')
prototype = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prototype)
FONT_DIR = Path(os.environ.get('SPIKE_FONTS_DIR', Path.home() / '.local/share/fonts/us009'))
prototype.FONT_REG = str(FONT_DIR / 'Inter-Regular.otf')
prototype.FONT_BOLD = str(FONT_DIR / 'Inter-SemiBold.otf')


def text(n):
    return ('Spécimen synthétique ' * (n // 20 + 1))[:n]


def fixture(photos=30, maximum=False):
    data = json.loads((TEMPLATE / 'samples/specimen.json').read_text())
    data['_company'] = json.loads((TEMPLATE / 'config/company.json').read_text())
    dep, ret = data['departure'], data['return']
    # 10-photo timing input uses four short damage records; stress input uses ten.
    count = 10 if photos == 30 else 4
    dep['reference_set']['photos'] = [
        {'id': f'ref-{angle}', 'angle': angle} for angle in (prototype.ANGLES if photos == 30 else ['front','rear','left','right'])]
    dep['open_damages'] = []
    ret['new_damages'] = []
    for i in range(count):
        ret['new_damages'].append({
            'id': f'damage-{i}', 'comment': f'Dommage fictif {i + 1:02d} : rayure de spécimen',
            'estimate': {'amount': 123.45 + i, 'mode': 'billed' if i % 2 else 'indicative'},
            'photos': [{'id': f'damage-{i}-photo', 'taken_at': ret['at']}]})
    if photos == 30:
        old = copy.deepcopy(json.loads((TEMPLATE / 'samples/specimen.json').read_text())['departure']['open_damages'][0])
        for i in range(9):
            damage = copy.deepcopy(old)
            damage['id'] = f'prior-damage-{i}'
            damage['photos'] = [{'id': f'prior-{i}', 'taken_at': dep['at']}]
            dep['open_damages'].append(damage)
    data['amendments'] = []
    if maximum:
        c, r, ad, veh = data['contract'], data['renter'], data['additional_driver'], data['vehicle']
        for k in ('pickup_place', 'return_place', 'flight_train', 'intermediary'):
            c[k] = text(80)
        c['intermediary_phone'] = '0' * 40
        for k in ('first_name', 'last_name', 'birth_place', 'street', 'postcode', 'city', 'state',
                  'country', 'local_address', 'id_doc_number', 'id_doc_country', 'licence_number'):
            r[k] = text(80)
        # Syntactically plausible reserved-domain e-mail, exactly 254 characters.
        r['email'] = 's' * 64 + '@' + ('s' * 60 + '.') * 2 + 's' * 54 + '.example.test'
        assert len(r['email']) == 254
        r['phone'] = r['local_phone'] = '0' * 40
        r['additional_info'] = text(500)
        for k in ('first_name', 'last_name', 'licence_number'):
            ad[k] = text(80)
        dep['agent'] = text(80)
        veh['make_model'] = veh['colour'] = text(80)
        veh['plate'] = 'S' * 20
        c['rental_days'] = 2147483647
        for k in c['rates']:
            c['rates'][k] = 2147483647 if k in ('km_included', 'package_days') else 99999999.99
        for k in ('theft', 'accident'):
            c['deductible'][k] = 99999999.99
        c['deposit'] = 99999999.99
        for k in ('pricing_departure', 'pricing_final'):
            c[k] = {name: 99999999.99 for name in (
                'rental', 'extra_days', 'extra_km', 'rental_total_ht', 'under_25', 'extra_driver',
                'delivery', 'option_1', 'option_2', 'option_3', 'fuel', 'misc', 'damage',
                'total_ht', 'vat', 'total_ttc', 'total_prepaid', 'balance')}
            # Balance is signed numeric(10,2); the negative bound needs one more glyph.
            c[k]['balance'] = -99999999.99
    return data
