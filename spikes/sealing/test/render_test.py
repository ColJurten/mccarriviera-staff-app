"""Explicit Chromium regression: real schema maxima, one contract page, no clipping."""
import json
import sys
import tempfile
import unittest
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pymupdf
from playwright.sync_api import sync_playwright
from fixtures import HERE, TEMPLATE, fixture, prototype
from render import INSPECT, render


def normalized(value):
    return ''.join(unicodedata.normalize('NFC', str(value)).split())


class MaximumFieldRendering(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (HERE / 'output').mkdir(exist_ok=True)
        cls.work = tempfile.TemporaryDirectory(prefix='render-regression-', dir=HERE / 'output')
        cls.addClassCleanup(cls.work.cleanup)
        cls.cases = {}
        for lang in ('fr', 'en'):
            out = Path(cls.work.name) / lang
            metrics = render(30, True, lang, out)
            cls.cases[lang] = (out, metrics, json.loads((out / 'geometry.json').read_text()))

    def test_maximum_values_and_pricing_remain_on_page_one(self):
        data = fixture(30, True)
        for lang, (out, metrics, geometry) in self.cases.items():
            with self.subTest(language=lang), pymupdf.open(out / 'preview.pdf') as document:
                self.assertFalse(metrics['validation']['errors'])
                self.assertEqual(metrics['validation']['contractPages'], 1)
                # Real child bounds, not scrollHeight's minimum of clientHeight.
                self.assertGreaterEqual(metrics['validation']['page1']['remainingHeight'], 0)
                self.assertAlmostEqual(metrics['validation']['page1']['availableHeight'] -
                                       metrics['validation']['page1']['contentHeight'],
                                       metrics['validation']['page1']['remainingHeight'])
                self.assertGreaterEqual(metrics['validation']['page1']['valueFontPt'], 7.29)
                self.assertEqual(len(document), len(geometry['pages']))
                self.assertEqual(metrics['validation']['thumbnails'], 30)
                self.assertEqual(metrics['validation']['fullPhotos'], 30)
                self.assertEqual(metrics['validation']['damage'], 10)
                text = normalized(document[0].get_text())
                for value in [data['renter']['email'], data['renter']['additional_info'],
                              data['renter']['first_name'], data['renter']['last_name'],
                              data['additional_driver']['licence_number'],
                              data['vehicle']['plate'], data['contract']['rental_days']]:
                    self.assertIn(normalized(value), text)
                # Every printed telephone has all 40 digits, not a shortened fixture.
                self.assertEqual(text.count('0' * 40), 3)
                catalogue = json.loads((TEMPLATE / 'i18n' / f'{lang}.json').read_text())
                maximum_amount = normalized(prototype.Fmt(catalogue).money(99999999.99))
                # 18 complete departure + final pricing amounts, in addition to the rates/deposit.
                self.assertGreaterEqual(text.count(maximum_amount), 36)
                self.assertEqual(text.count(normalized(prototype.Fmt(catalogue).money(-99999999.99))), 2)
                self.assertIn(normalized(catalogue['pricing']['balance']), text)
                self.assertIn(normalized(catalogue['contract_declaration']['text']), text)
                self.assertIn(normalized(catalogue['acceptance']['text']), text)

    def test_all_page_boxes_match_in_both_languages(self):
        reference = self.cases['fr'][2]['pages'][0]
        for lang, (_, _, geometry) in self.cases.items():
            for index, page in enumerate(geometry['pages'], start=1):
                self.assertEqual(page['page'], index)
                for box in ('departure', 'return'):
                    for coordinate in ('x', 'y', 'width', 'height'):
                        with self.subTest(language=lang, page=index, box=box, coordinate=coordinate):
                            self.assertAlmostEqual(page[box][coordinate], reference[box][coordinate], delta=.05)

    def test_overflow_detection_still_rejects_oversized_text(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                page = browser.new_page()
                page.emulate_media(media='print')
                page.goto((self.cases['fr'][0] / 'preview.html').as_uri())
                page.evaluate('document.fonts.ready')
                page.add_style_tag(content='.pb-contract .kv td {font-size:18pt !important}')
                self.assertTrue(page.evaluate(INSPECT)['errors'])
            finally:
                browser.close()

    def test_headroom_tracks_a_child_moving_past_the_body(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                page = browser.new_page()
                page.emulate_media(media='print')
                page.goto((self.cases['en'][0] / 'preview.html').as_uri())
                page.evaluate('document.fonts.ready')
                before = page.evaluate(INSPECT)['page1']
                self.assertGreater(before['remainingHeight'], 0)
                delta = before['remainingHeight'] + 10
                page.evaluate("amount => document.querySelector('.pb-contract').lastElementChild.style.transform = `translateY(${amount}px)`", delta)
                after = page.evaluate(INSPECT)
                self.assertAlmostEqual(after['page1']['remainingHeight'], -10, delta=.05)
                self.assertAlmostEqual(before['remainingHeight'] - after['page1']['remainingHeight'], delta, delta=.05)
                self.assertTrue(after['errors'])
            finally:
                browser.close()


if __name__ == '__main__':
    unittest.main()
