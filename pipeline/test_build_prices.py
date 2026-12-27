"""Tests unitarios (sin red) para pipeline/build_prices.py.

Cubre los 10 puntos de la auditoria y las reglas del formato nuevo de data/lecturas/*.json.
"""
import datetime as dt
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import build_prices as bp


def make_fixture(tmp: pathlib.Path, cards, sets, raw_mercari=None, lecturas=None, vistos_eu=None, espana=None, fx_rates=None):
    app = tmp / "app"
    app.mkdir(parents=True, exist_ok=True)
    (tmp / "lecturas").mkdir(exist_ok=True)
    (app / "cards.json").write_text(json.dumps(cards, ensure_ascii=False), encoding="utf8")
    (app / "sets.json").write_text(json.dumps(sets, ensure_ascii=False), encoding="utf8")
    if espana is None:
        espana = {
            "visto": "2026-12-24",
            "tipos": [
                {"tipo": "EU 1", "eur": 0.20, "src": "Wallapop", "url": "https://w/1", "comun": True, "grupo": "Comunes europeas"},
                {"tipo": "EU 2", "eur": 0.34, "src": "Vinted", "url": "https://v/2", "comun": True, "grupo": "Comunes europeas"},
                {"tipo": "JP C1", "eur": 0.20, "src": "Vinted", "url": "https://v/3", "grupo": "Comunes japonesas"},
                {"tipo": "JP C2", "eur": 0.50, "src": "Vinted", "url": "https://v/4", "grupo": "Comunes japonesas"},
                {"tipo": "Plat", "eur": 1.50, "src": "Vinted", "url": "https://v/5", "grupo": "Plateadas"},
                {"tipo": "Dor", "eur": 4.00, "src": "Wallapop", "url": "https://w/6", "grupo": "Doradas"},
            ],
        }
    (app / "espana.json").write_text(json.dumps(espana, ensure_ascii=False), encoding="utf8")
    if fx_rates is None:
        fx_rates = {"2026-12-24": {"JPY": 173.21, "USD": 1.0695, "GBP": 0.83}}
    (tmp / "fx_rates.json").write_text(json.dumps(fx_rates, ensure_ascii=False), encoding="utf8")
    if raw_mercari is not None:
        (tmp / "raw_mercari.jsonl").write_text(
            "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in raw_mercari),
            encoding="utf8",
        )
    if vistos_eu is not None:
        (tmp / "vistos_eu.txt").write_text(vistos_eu, encoding="utf8")
    if lecturas:
        for name, data in lecturas.items():
            (tmp / "lecturas" / name).write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    return tmp


def card(cid, set_code, num, rar="", name="Carta", jp="円堂 守", var=""):
    return {
        "id": cid, "set": set_code, "num": num, "name": name, "romaji": "", "jp": jp,
        "eu": "", "type": "Jugador", "pos": "FW", "attr": "F", "team": "Raimon",
        "rar": rar, "var": var, "img": [["a/aa/x.png", 1, 200, 280]],
    }


def set_obj(code, serie="go", kind="sobre", n=68, eu=False):
    return {"code": code, "serie": serie, "name": code, "kind": kind, "prod": code, "jp": "", "date": "2012-01-01", "n": n, "eu": eu}


class TestBuildPrices(unittest.TestCase):
    def run_pipeline(self, tmp, **kw):
        return bp.build_prices(
            data_dir=tmp,
            offline=kw.pop("offline", True),
            fx_date=kw.pop("fx_date", "2026-12-24"),
            today=kw.pop("today", dt.date(2026, 12, 24)),
            use_db=False,
            write_outputs=kw.pop("write_outputs", True),
            **kw,
        )

    def test_01_mercari_floor_suelo_and_monotonic_reference(self):
        # 10 comunes + 10 U (caras) + 10 R (mas baratas) + 10 SR + 10 LR en serie ie
        sets = [set_obj("1-1", serie="ie", n=100)]
        cards = (
            [card(f"1-1-{i:03}", "1-1", f"{i:03}", "C") for i in range(1, 13)]
            + [card(f"1-1-{i:03}", "1-1", f"{i:03}", "U") for i in range(21, 33)]
            + [card(f"1-1-{i:03}", "1-1", f"{i:03}", "R") for i in range(41, 53)]
            + [card(f"1-1-{i:03}", "1-1", f"{i:03}", "SR") for i in range(61, 73)]
        )
        # Anuncios a 300 JPY (suelo) en C y R, mas precios no-suelo donde U > R (debe aplanarse monotonicamente)
        raw = [
            {"url": f"/item/c{i}", "title": f"イナズマイレブンTCG 1-1 {i:03}/100[C]：円堂 守", "price": "¥300", "sold": False, "seen": "2026-12-24"}
            for i in range(1, 10)
        ] + [
            {"url": f"/item/u{i}", "title": f"イナズマイレブンTCG 1-1 {i:03}/100[U]：円堂 守", "price": "¥500", "sold": False, "seen": "2026-12-24"}
            for i in range(21, 30)
        ] + [
            {"url": f"/item/sr{i}", "title": f"イナズマイレブンTCG 1-1 {i:03}/100[SR]：円堂 守", "price": "¥900", "sold": False, "seen": "2026-12-24"}
            for i in range(61, 70)
        ]
        # R a 1,00 EUR en Vinted (no suelo), mas barato que U (500 JPY = 2,89 EUR)
        lecturas = {
            "r.json": [
                {"w": "vinted", "url": f"https://www.vinted.es/items/{i}", "precio": 1.0, "moneda": "EUR", "por": "carta", "cartas": f"1-1-{i:03}", "tipo": "oferta", "visto": "2026-12-24"}
                for i in range(41, 51)
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw, lecturas=lecturas)
            out, stats, refs, _ = self.run_pipeline(tmp)
            # Comun con anuncio a 300 JPY sigue existiendo pero marcada con suelo: True
            self.assertEqual(out["1-1-001"]["k"], "o")
            self.assertTrue(out["1-1-001"]["suelo"])
            self.assertTrue(out["1-1-001"]["obs"][0]["suelo"])
            # Comun sin anuncio usa orientativo de lote (0,35 EUR), NO 1,73 EUR
            self.assertEqual(out["1-1-012"]["k"], "r")
            self.assertAlmostEqual(out["1-1-012"]["v"], 0.35, places=2)
            # Monotonicidad: C <= U <= R <= SR
            self.assertLessEqual(out["1-1-012"]["v"], out["1-1-032"]["v"])
            self.assertLessEqual(out["1-1-032"]["v"], out["1-1-052"]["v"])
            self.assertLessEqual(out["1-1-052"]["v"], out["1-1-072"]["v"])

    def test_02_lot_splitting_scale_eu_foreign_and_absurd_ratio(self):
        sets = [
            set_obj("IG-08", serie="go", n=68, eu=False),
            set_obj("FF", serie="ie", n=100, eu=True),
            set_obj("S1", serie="ie", n=25, eu=True),
        ]
        cards = [
            card("IG-08-010", "IG-08", "010", "C"),
            card("IG-08-011", "IG-08", "011", "C"),
            card("IG-08-012", "IG-08", "012", "SR"),
            card("IG-08-013", "IG-08", "013", "C"),
            card("S1-02", "S1", "02", "C"),
            card("S1-03", "S1", "03", "C"),
        ]
        # IG-08-010 tiene anuncio suelo 300 JPY: en el reparto del lote NO debe usar 1,73 frente a 0,35
        raw = [
            {"url": "/item/fl1", "title": "イナズマイレブンTCG IG-08 010/068[C]：円堂 守", "price": "¥300", "sold": False, "seen": "2026-12-24"}
        ]
        lecturas = {
            "lotes.json": {
                "visto": "2026-12-24",
                "lotes": [
                    # Lote normal JP: 1 comun identificada + 1 comun suelo + 1 SR + 1 comun sin identificar = 5 EUR
                    {"w": "vinted", "id": "ok1", "eur": 5.0, "por": "lote", "n": 4, "cartas": "IG-08-010 IG-08-011 IG-08-012"},
                    # Lote con objeto ajeno (llavero): descartado
                    {"w": "ebay", "id": "llavero", "eur": 45.0, "por": "lote", "n": 4, "cartas": "IG-08-013", "nota": "incluye un llavero"},
                    # Lote con relacion precio/suma absurda (50 EUR por 2 comunes): descartado
                    {"w": "ebay", "id": "absurdo", "eur": 50.0, "por": "lote", "n": 2, "cartas": "IG-08-013"},
                    # Lote europeo valido: 4 comunes EU a 1,08 EUR (0,27 c/u)
                    {"w": "vinted", "id": "eu1", "eur": 1.08, "por": "lote", "n": 4, "cartas": "S1-02 S1-03"},
                ],
            }
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw, lecturas=lecturas)
            out, stats, _, _ = self.run_pipeline(tmp)
            # En ok1, IG-08-010 (con suelo) e IG-08-011 (sin anuncio) deben recibir exactamente la misma parte (~0,35)
            l10 = [o["eur"] for o in out["IG-08-010"]["obs"] if o["k"] == "lote"][0]
            l11 = [o["eur"] for o in out["IG-08-011"]["obs"] if o["k"] == "lote"][0]
            self.assertAlmostEqual(l10, l11, places=2)
            # IG-08-013 no debe recibir nada de los lotes descartados (ajeno / absurdo)
            self.assertEqual(out["IG-08-013"]["k"], "r")
            self.assertEqual(stats["drop"]["lote con objetos ajenos"], 1)
            self.assertEqual(stats["drop"]["lote relación absurda"], 1)
            # Lote europeo reparte a 0,27 EUR por carta con escala europea
            self.assertEqual(out["S1-02"]["k"], "l")
            self.assertAlmostEqual(out["S1-02"]["v"], 0.27, places=2)

    def test_03_sale_capped_by_direct_ask_divergence_and_damaged(self):
        sets = [set_obj("IG-08", serie="go", n=68), set_obj("IG-13", serie="go", n=78)]
        cards = [
            card("IG-08-011", "IG-08", "011", "C"),
            card("IG-13-078", "IG-13", "078", "XR"),
            card("IG-08-005", "IG-08", "005", "LR"),
        ]
        raw = [
            # Venta normal 800 JPY (4,62 EUR) en IG-08-011
            {"url": "/item/s1", "title": "イナズマイレブンTCG IG-08 011/068[C]：円堂 守", "price": "¥800", "sold": True, "seen": "2026-12-24"},
            # IG-08-005: una venta normal 15000 JPY y una danada 状態B 4000 JPY
            {"url": "/item/b1", "title": "イナズマイレブンTCG IG-08 005/068[IR]：ベータ", "price": "¥15000", "sold": True, "seen": "2026-12-24"},
            {"url": "/item/b2", "title": "状態B イナズマイレブンTCG IG-08 005/068[IR]：ベータ", "price": "¥4000", "sold": True, "seen": "2026-12-24"},
        ]
        lecturas = {
            "x.json": [
                # Oferta directa a 0,50 EUR limita la venta de 4,62 EUR
                {"w": "wallapop", "url": "https://es.wallapop.com/item/1", "precio": 0.50, "moneda": "EUR", "por": "carta", "cartas": "IG-08-011", "tipo": "oferta", "visto": "2026-12-24"},
                # Dos ventas muy distintas (25,49 y 3,18) en IG-13-078: no hace media
                {"w": "ebay", "url": "https://www.ebay.es/itm/1", "precio": 25.49, "moneda": "EUR", "por": "carta", "cartas": "IG-13-078", "tipo": "venta", "vendida": "2026-11-26", "visto": "2026-12-24"},
                {"w": "mercari", "url": "https://jp.mercari.com/item/2", "precio": 550, "moneda": "JPY", "por": "carta", "cartas": "IG-13-078", "tipo": "venta", "vendida": "sin fecha", "visto": "2026-12-24"},
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw, lecturas=lecturas)
            out, _, _, _ = self.run_pipeline(tmp)
            # Tope por anuncio directo mas barato
            self.assertEqual(out["IG-08-011"]["k"], "v")
            self.assertAlmostEqual(out["IG-08-011"]["v"], 0.50, places=2)
            self.assertAlmostEqual(out["IG-08-011"]["tope_oferta"], 0.50, places=2)
            # Dos ventas dispares: sin precio fijo, muestra rango y observaciones
            self.assertNotIn("k", out["IG-13-078"])
            self.assertEqual(out["IG-13-078"]["motivo"], "ventas_dispares")
            self.assertEqual(len(out["IG-13-078"]["obs"]), 2)
            # Danada excluida del precio normal de IG-08-005 (queda 86,60 EUR, no 54,84)
            self.assertEqual(out["IG-08-005"]["k"], "v")
            self.assertAlmostEqual(out["IG-08-005"]["v"], round(15000 / 173.21, 2), places=2)
            self.assertEqual(out["IG-08-005"]["n"], 1)
            self.assertTrue(any(o.get("danada") for o in out["IG-08-005"]["obs"]))

    def test_04_ebay_only_open_without_reference_has_no_price_but_keeps_obs(self):
        sets = [set_obj("IG-13", serie="go", n=78)]
        cards = [card("IG-13-071", "IG-13", "071", "XR")]
        lecturas = {
            "e.json": [
                {"w": "ebay", "url": "https://www.ebay.es/itm/999", "precio": 22.99, "moneda": "EUR", "por": "carta", "cartas": "IG-13-071", "tipo": "oferta", "visto": "2026-12-24"}
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, lecturas=lecturas)
            out, _, _, _ = self.run_pipeline(tmp)
            self.assertIn("IG-13-071", out)
            self.assertNotIn("k", out["IG-13-071"])
            self.assertNotIn("v", out["IG-13-071"])
            self.assertEqual(out["IG-13-071"]["motivo"], "solo_ebay")
            self.assertEqual(len(out["IG-13-071"]["obs"]), 1)

    def test_05_buyee_auctions_marked_and_ignored_as_min_or_cap(self):
        sets = [set_obj("IG-P4", serie="go", kind="promo", n=35)]
        cards = [
            card("IG-P4-003", "IG-P4", "003", "P"),
            card("IG-P4-004", "IG-P4", "004", "P"),
        ]
        lecturas = {
            "b.json": [
                # Venta 39,09 EUR + subasta Buyee a 540 JPY (3,12 EUR): la subasta NO hace de tope
                {"w": "ebay", "url": "https://www.ebay.es/itm/10", "precio": 39.09, "moneda": "EUR", "por": "carta", "cartas": "IG-P4-003", "tipo": "venta", "vendida": "2026-12-21", "visto": "2026-12-24"},
                {"w": "buyee", "url": "https://buyee.jp/item/jdirectitems/auction/b123", "jpy": 540, "por": "carta", "cartas": "IG-P4-003", "visto": "2026-12-24"},
                # Solo subasta Buyee en IG-P4-004: NO fija precio
                {"w": "buyee", "url": "https://buyee.jp/item/jdirectitems/auction/b456", "jpy": 300, "por": "carta", "cartas": "IG-P4-004", "visto": "2026-12-24"},
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, lecturas=lecturas)
            out, _, _, _ = self.run_pipeline(tmp)
            self.assertEqual(out["IG-P4-003"]["k"], "v")
            self.assertAlmostEqual(out["IG-P4-003"]["v"], 39.09, places=2)
            self.assertNotIn("tope_oferta", out["IG-P4-003"])
            self.assertTrue(any(o.get("subasta") for o in out["IG-P4-003"]["obs"]))
            self.assertNotIn("k", out["IG-P4-004"])
            self.assertEqual(out["IG-P4-004"]["motivo"], "solo_subasta")
            self.assertTrue(out["IG-P4-004"]["obs"][0]["subasta"])

    def test_06_bad_assignments_denom_tapete_two_card_variant_and_r2_fix(self):
        sets = [
            set_obj("IG-08", serie="go", n=68),
            set_obj("IG-09", serie="go", n=65),
            set_obj("R2", serie="ie", n=171),
            set_obj("2-1", serie="ie", n=58),
            set_obj("P", serie="ie", kind="promo", n=60),
            set_obj("IGS-08", serie="go", kind="mazo", n=26),
        ]
        cards = [
            card("IG-08-027", "IG-08", "027", "C"),
            card("IG-09-056", "IG-09", "056", "R"),
            card("R2-100", "R2", "100", ""),
            card("R2-111", "R2", "111", ""),
            card("2-1-11", "2-1", "11", "SR"),
            card("P-36", "P", "36", "", jp="円堂 守"),
            card("IG-08-014", "IG-08", "014", "R"),
            card("IGS-08-018", "IGS-08", "018", "C"),
        ]
        raw = [
            {"url": "/item/d1", "title": "イナズマイレブンGO TCG 雨宮太陽 IG-08 027/086", "price": "¥4500", "sold": False, "seen": "2026-12-24"},
            {"url": "/item/d2", "title": "イナズマイレブンGO TCG フラン IG-09 056/068", "price": "¥2000", "sold": False, "seen": "2026-12-24"},
            {"url": "/item/t1", "title": "イナズマイレブン 下敷き + カード R2-100/171", "price": "¥2500", "sold": False, "seen": "2026-12-24"},
            {"url": "/item/p1", "title": "【中古】イナズマイレブンTCG P-36/37[PR]：円堂 守 /吹雪 士郎", "price": "¥330", "sold": True, "seen": "2026-12-24"},
            {"url": "/item/v1", "title": "【中古】イナズマイレブンTCG IG-08 014/068[爆熱モードキラ]：錦 龍馬", "price": "¥600", "sold": True, "seen": "2026-12-24"},
            {"url": "/item/v2", "title": "【中古】イナズマイレブンTCG IGS-08 018/026[-]：剣城 京介(箔押しホロ仕様)", "price": "¥600", "sold": True, "seen": "2026-12-24"},
            # R2-111/171 NO debe chocar con 2-1-11
            {"url": "/item/r2", "title": "【中古】イナズマイレブンTCG R2-111/171[C]：松野空介", "price": "¥400", "sold": False, "seen": "2026-12-24"},
        ]
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw)
            out, stats, _, _ = self.run_pipeline(tmp)
            self.assertEqual(stats["drop"]["denominador incorrecto"], 2)
            self.assertEqual(stats["drop"]["lote o sellado"], 1)
            self.assertEqual(stats["drop"]["varias cartas"], 1)
            self.assertEqual(stats["drop"]["variante"], 2)
            self.assertNotIn("IG-09-056", out)
            self.assertNotIn("R2-100", out)
            self.assertNotIn("P-36", out)
            self.assertEqual(out["R2-111"]["obs"][0]["orig"], 400)

    def test_07_reproducibility_cards_unchanged_rar_after_filters_and_fx_offline(self):
        sets = [set_obj("EP-03", serie="ep", n=60), set_obj("R1", serie="ie", n=108)]
        cards = [
            card("EP-03-018", "EP-03", "018", ""),
            card("R1-010", "R1", "010", ""),
        ]
        raw = [
            # Variante descartada: NO debe rellenar rar_seen para EP-03-018
            {"url": "/item/var", "title": "【中古】イナズマイレブンTCG EP-03-018[IR]：吹雪 アツヤ(パラレル版)", "price": "¥2000", "sold": True, "seen": "2026-12-24"},
            {"url": "/item/ok", "title": "【中古】イナズマイレブンTCG R1 010/108[SR]：円堂 守", "price": "¥500", "sold": False, "seen": "2026-12-24"},
        ]
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw)
            before_cards = (tmp / "app" / "cards.json").read_text(encoding="utf8")
            out1, stats1, _, _ = self.run_pipeline(tmp, offline=True, fx_date="2026-12-24")
            after_cards = (tmp / "app" / "cards.json").read_text(encoding="utf8")
            out2, stats2, _, _ = self.run_pipeline(tmp, offline=True, fx_date="2026-12-24")
            self.assertEqual(before_cards, after_cards)  # Nunca modifica cards.json
            self.assertEqual(out1, out2)
            self.assertEqual(stats1, stats2)
            self.assertNotIn("EP-03-018", out1)
            # Conserva precio original y moneda
            self.assertEqual(out1["R1-010"]["obs"][0]["orig"], 500)
            self.assertEqual(out1["R1-010"]["obs"][0]["cur"], "JPY")

    def test_08_duplicates_same_url_and_espejo_de(self):
        sets = [set_obj("P2", serie="ie", kind="promo", n=60)]
        cards = [card("P2-15", "P2", "15", "P")]
        vistos = "# 2026-12-24\nwallapop|item-1|4.00||Shawn P2-15\nvinted|222|5.00||Shawn P2-15\n"
        lecturas = {
            "a.json": [
                # Duplicado exacto de URL con vistos_eu.txt
                {"w": "wallapop", "url": "https://es.wallapop.com/item/item-1", "precio": 4.0, "moneda": "EUR", "por": "carta", "cartas": "P2-15", "tipo": "oferta", "visto": "2026-12-24"},
                # Espejo de Wallapop en Vinted: no debe contarse en n
                {"w": "vinted", "url": "https://www.vinted.es/items/222", "precio": 5.0, "moneda": "EUR", "por": "carta", "cartas": "P2-15", "tipo": "oferta", "espejo_de": "https://es.wallapop.com/item/item-1", "visto": "2026-12-24"},
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, vistos_eu=vistos, lecturas=lecturas)
            out, stats, _, _ = self.run_pipeline(tmp)
            self.assertEqual(len(out["P2-15"]["obs"]), 2)  # 1 wallapop + 1 vinted (sin duplicar URL)
            self.assertEqual(out["P2-15"]["n"], 1)  # Solo cuenta el original, no el espejo
            self.assertAlmostEqual(out["P2-15"]["v"], 4.0, places=2)
            self.assertGreaterEqual(stats["drop"]["duplicado url"], 2)

    def test_09_mercari_thumbnail_ts_not_used_as_sale_date(self):
        sets = [set_obj("IG-08", serie="go", n=68)]
        cards = [card("IG-08-001", "IG-08", "001", "LR"), card("IG-08-002", "IG-08", "002", "LR")]
        raw = [
            {"url": "/item/ts1", "title": "イナズマイレブンTCG IG-08 001/068[IR]：円堂 守", "price": "¥5000", "sold": True, "ts": "1760000000", "seen": "2026-12-24"},
            {"url": "/item/ts2", "title": "イナズマイレブンTCG IG-08 002/068[IR]：円堂 守", "price": "¥5000", "sold": True, "ts": "1760000000", "sold_on": "2026-12-20", "seen": "2026-12-24"},
        ]
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, raw_mercari=raw)
            out, _, _, _ = self.run_pipeline(tmp)
            self.assertIsNone(out["IG-08-001"]["obs"][0]["d"])
            self.assertEqual(out["IG-08-002"]["obs"][0]["d"], "2026-12-20")

    def test_10_new_lecturas_format_tipos_monedas_seguridad_y_ediciones(self):
        sets = [
            set_obj("IG-14", serie="go", n=80, eu=False),
            set_obj("FF", serie="ie", n=100, eu=True),
        ]
        cards = [
            card("IG-14-001", "IG-14", "001", "LR"),
            card("IG-14-002", "IG-14", "002", "LR"),
            card("IG-14-003", "IG-14", "003", "LR"),
            card("IG-14-004", "IG-14", "004", "LR"),
            card("IG-14-005", "IG-14", "005", "LR"),
            card("FF-001", "FF", "001", "SR"),
            card("FF-002", "FF", "002", "SR"),
        ]
        lecturas = {
            "nuevas.json": [
                # tienda con stock en GBP -> cuenta como oferta abierta y convierte GBP->EUR conservando orig/cur
                {"w": "surugaya", "url": "https://shop.example/1", "titulo": "IG-14-001", "precio": 8.30, "moneda": "GBP", "por": "carta", "cartas": "IG-14-001", "tipo": "tienda", "edicion": "japonesa", "seguridad": "alta", "visto": "2026-12-24", "nota": "en stock"},
                # tienda agotada -> NO fija precio
                {"w": "surugaya", "url": "https://shop.example/2", "titulo": "IG-14-002", "precio": 1000, "moneda": "JPY", "por": "carta", "cartas": "IG-14-002", "tipo": "tienda", "edicion": "japonesa", "seguridad": "alta", "visto": "2026-12-24", "nota": "agotado"},
                # compra (buylist) e historico -> NO fijan precio por si solos
                {"w": "surugaya", "url": "https://shop.example/3a", "titulo": "IG-14-003", "precio": 1500, "moneda": "JPY", "por": "carta", "cartas": "IG-14-003", "tipo": "compra", "visto": "2026-12-24"},
                {"w": "magi", "url": "https://magi.camp/3b", "titulo": "IG-14-003", "precio": 2000, "moneda": "JPY", "por": "carta", "cartas": "IG-14-003", "tipo": "historico", "vendida": "2022-05-01", "visto": "2026-12-24"},
                # seguridad baja -> NO fija precio
                {"w": "ebay", "url": "https://www.ebay.es/itm/low", "titulo": "IG-14-004", "precio": 12.0, "moneda": "USD", "por": "carta", "cartas": "IG-14-004", "tipo": "venta", "vendida": "2026-12-20", "seguridad": "baja", "visto": "2026-12-24"},
                # edicion espanola en carta japonesa -> NO se mezcla
                {"w": "vinted", "url": "https://www.vinted.es/items/es1", "titulo": "IG-14-005", "precio": 5.0, "moneda": "EUR", "por": "carta", "cartas": "IG-14-005", "tipo": "venta", "edicion": "espanola", "seguridad": "alta", "visto": "2026-12-24"},
                # carta europea FF-001: venta espanola 40 EUR + oferta francesa 20 EUR -> NO mezcla idiomas
                {"w": "vinted", "url": "https://www.vinted.es/items/ffes", "titulo": "FF-001 ES", "precio": 40.0, "moneda": "EUR", "por": "carta", "cartas": "FF-001", "tipo": "oferta", "edicion": "espanola", "seguridad": "alta", "visto": "2026-12-24"},
                {"w": "vinted", "url": "https://www.vinted.es/items/fffr", "titulo": "FF-001 FR", "precio": 20.0, "moneda": "EUR", "por": "carta", "cartas": "FF-001", "tipo": "oferta", "edicion": "francesa", "seguridad": "alta", "visto": "2026-12-24"},
                # carta europea FF-002: solo edicion japonesa -> NO fija precio
                {"w": "mercari", "url": "https://jp.mercari.com/item/ffjp", "titulo": "FF-002 JP", "precio": 1000, "moneda": "JPY", "por": "carta", "cartas": "FF-002", "tipo": "venta", "edicion": "japonesa", "seguridad": "alta", "visto": "2026-12-24"},
            ]
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, lecturas=lecturas)
            out, _, _, _ = self.run_pipeline(tmp)
            # tienda con stock en GBP
            self.assertEqual(out["IG-14-001"]["k"], "o")
            self.assertAlmostEqual(out["IG-14-001"]["v"], 10.0, places=2)  # 8.30 / 0.83
            self.assertEqual(out["IG-14-001"]["obs"][0]["orig"], 8.3)
            self.assertEqual(out["IG-14-001"]["obs"][0]["cur"], "GBP")
            # tienda agotada no fija precio
            self.assertNotIn("k", out["IG-14-002"])
            self.assertTrue(out["IG-14-002"]["obs"][0]["agotado"])
            # compra e historico no fijan precio
            self.assertNotIn("k", out["IG-14-003"])
            self.assertEqual(len(out["IG-14-003"]["obs"]), 2)
            # seguridad baja no fija precio
            self.assertNotIn("k", out["IG-14-004"])
            self.assertEqual(out["IG-14-004"]["motivo"], "seguridad_baja")
            # edicion espanola no fija precio de carta japonesa
            self.assertNotIn("k", out["IG-14-005"])
            self.assertEqual(out["IG-14-005"]["motivo"], "otra_edicion")
            # FF-001 mantiene 40 EUR (espanola), sin mezclarse con 20 EUR francesa
            self.assertEqual(out["FF-001"]["k"], "o")
            self.assertAlmostEqual(out["FF-001"]["v"], 40.0, places=2)
            self.assertEqual(out["FF-001"]["n"], 1)
            self.assertTrue(any(o.get("otra_edicion") and o.get("edicion") == "francesa" for o in out["FF-001"]["obs"]))
            # FF-002 solo japonesa -> sin precio
            self.assertNotIn("k", out["FF-002"])
            self.assertEqual(out["FF-002"]["motivo"], "otra_edicion")


    def test_reparto_compartido_con_la_app(self):
        j = json.loads((pathlib.Path(__file__).parent.parent / "test" / "reparto_casos.json").read_text(encoding="utf8"))
        for c in j["casos"]:
            with self.subTest(c["nombre"]):
                self.assertEqual(bp.repartir_lote(c["eur"], c["ids"], c["pesos"], c["n"], j["tipos"]), c["partes"])

    def test_buzon_venta_sustituye_a_la_oferta_y_guarda_los_pesos(self):
        sets = [set_obj("IG-06", serie="go")]
        cards = [card("IG-06-001", "IG-06", "001", "SR"), card("IG-06-002", "IG-06", "002", "R"), card("IG-06-003", "IG-06", "003", "SR")]
        una = {"w": "Vinted", "moneda": "EUR", "por": "carta", "n": None, "cartas": "IG-06-001", "edicion": "japonesa", "estado": "", "seguridad": "alta", "nota": "", "espejo_de": None}
        lecturas = {
            "buzon.json": [
                {**una, "url": "https://www.vinted.es/items/111", "titulo": "Carta", "precio": 6, "eur": 6, "tipo": "venta", "vendida": "2026-12-23", "visto": "2026-12-23"},
                {**una, "url": "https://www.vinted.es/items/222", "titulo": "Lote", "precio": 9, "eur": 9, "por": "lote", "n": 6, "cartas": "IG-06-001 IG-06-002", "tipo": "oferta", "vendida": None, "visto": "2026-12-23"},
                {**una, "url": "https://www.vinted.es/items/333", "titulo": "Rebajada", "precio": 5, "eur": 5, "cartas": "IG-06-003", "tipo": "oferta", "vendida": None, "visto": "2026-12-23"},
            ],
            "vinted_wallapop.json": [{**una, "url": "https://www.vinted.es/items/333", "titulo": "Vieja", "precio": 8, "eur": 8, "cartas": "IG-06-003", "tipo": "oferta", "vendida": None, "visto": "2026-12-01"}],
        }
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cards, sets, lecturas=lecturas, vistos_eu="# leido el 2026-12-01\nvinted|111|8.00||Carta IG-06 001\n")
            out, stats, _, _ = self.run_pipeline(tmp)
            self.assertEqual((out["IG-06-001"]["k"], out["IG-06-001"]["v"]), ("v", 6.0))
            self.assertEqual(sum(o["url"].endswith("/111") for o in out["IG-06-001"]["obs"]), 1)
            self.assertEqual(out["IG-06-003"]["v"], 5.0)
            self.assertEqual(stats["lots"], 1)
            rep = json.loads((tmp / "app" / "reparto.json").read_text(encoding="utf8"))
            self.assertEqual(rep["pesos"]["IG-06-001"], 6.0)
            self.assertEqual(rep["pesos"]["IG-06-002"], "plateada")
            partes = bp.repartir_lote(9, ["IG-06-001", "IG-06-002"], rep["pesos"], 6, rep["tipos"]["jp"])
            self.assertEqual(out["IG-06-002"]["v"], partes["IG-06-002"])


class SinRecogida(unittest.TestCase):
    def test_huella_igual_que_la_de_la_app(self):
        for nl in ("\n", "\r\n"):
            with tempfile.TemporaryDirectory() as t:
                d = pathlib.Path(t)
                (d / "lecturas").mkdir()
                (d / "vistos_eu.txt").write_bytes(f"eBay|1|2,50{nl}円堂{nl}".encode("utf8"))
                (d / "lecturas" / "b.json").write_bytes(f'{{"b":1}}{nl}'.encode("utf8"))
                (d / "lecturas" / "a.json").write_bytes(f'{{"a":"ñ"}}{nl}'.encode("utf8"))
                self.assertEqual(bp.huella_lecturas(d), "c7305256f084c5cb5b0f586e3357b6f3919d18a6")

    def test_los_anuncios_no_caducan_por_el_calendario(self):
        def pasada(hoy, vistos):
            raw = [{"title": f"イナズマイレブン IG-01-00{i} 円堂 守", "price": 1000 * i, "cur": "JPY", "sold": False, "seen": s, "url": f"https://jp.mercari.com/item/m{i}"} for i, s in enumerate(vistos, 1)]
            with tempfile.TemporaryDirectory() as t:
                d = make_fixture(pathlib.Path(t), [card("IG-01-001", "IG-01", "001"), card("IG-01-002", "IG-01", "002")], [set_obj("IG-01")], raw_mercari=raw)
                out, stats, *_ = bp.build_prices(data_dir=d, offline=True, today=dt.date.fromisoformat(hoy))
                return out, stats, json.loads((d / "historial" / f"{hoy}.json").read_text(encoding="utf8"))
        a, b = pasada("2026-12-25", ["2026-12-24"] * 2), pasada("2027-06-01", ["2026-12-24"] * 2)
        self.assertEqual(b[1]["listings"], 2)
        self.assertEqual(a[2], b[2], "sin recogida, el mes repite los valores")
        self.assertEqual(b[1]["read"], "2026-12-24")
        self.assertTrue(b[2] and all(x[2] == "2026-12-24" for x in b[2].values()))
        self.assertEqual(pasada("2027-06-01", ["2026-12-24", "2027-05-30"])[1]["listings"], 1, "si se vuelve a recoger, lo que ya no sale caduca")


class CartaDanada(unittest.TestCase):
    def test_sin_aranazos_no_es_danada(self):
        from build_prices import esta_danada
        for t in ("目立った傷や汚れなし", "傷なし 美品", "汚れはありません", ""):
            self.assertFalse(esta_danada(t), t)
        for t in ("状態B", "やや傷や汚れあり", "傷あり", "ジャンク"):
            self.assertTrue(esta_danada(t), t)


class TopeDeVenta(unittest.TestCase):
    def test_un_solo_anuncio_no_hunde_una_venta(self):
        from build_prices import tope
        self.assertIsNone(tope(86.6, []))
        self.assertIsNone(tope(86.6, [5.0]))
        self.assertEqual(tope(86.6, [60.0]), 60.0)
        self.assertEqual(tope(4.62, [0.5]), 0.5)
        self.assertEqual(tope(16.99, [0.25, 0.5]), 0.25)
        self.assertEqual(tope(20.0, [1.0, 15.0]), 15.0)


def anuncio(carta, precio, url="", w="Vinted", **mas):
    return {"w": w, "url": url, "titulo": "", "precio": precio, "moneda": "EUR", "por": "carta", "cartas": carta, "tipo": "oferta", "visto": "2026-12-24", "seguridad": "alta", **mas}


def vinted(n):
    return f"https://www.vinted.es/items/{n}"


class PedirNoEsVender(unittest.TestCase):
    """El mismo vendedor cuenta una vez, y lo que pide uno solo se compara antes de darlo por bueno."""

    def calcula(self, lecturas, cartas=None, sets=None, **kw):
        cartas = cartas or [card("FF-001", "FF", "001", "SR"), card("FF-002", "FF", "002", "SR")]
        with tempfile.TemporaryDirectory() as d:
            tmp = make_fixture(pathlib.Path(d), cartas, sets or [set_obj("FF", serie="ie", n=100, eu=True)], lecturas={"a.json": lecturas}, **kw)
            out, stats, *_ = bp.build_prices(data_dir=tmp, offline=True, fx_date="2026-12-24", today=dt.date(2026, 12, 27), use_db=False)
            return out, stats, json.loads((tmp / "historial" / "2026-12-27.json").read_text(encoding="utf8"))

    otra = [anuncio("FF-001", 22, vinted(9000000000), edicion="francesa"),
            anuncio("FF-001", 14, "https://web.archive.org/1", w="UltraJeux (Wayback Machine)", tipo="historico", vendida="2012-05-25", edicion="francesa"),
            anuncio("FF-001", 14, "https://web.archive.org/2", w="UltraJeux (Wayback Machine)", tipo="historico", vendida="2015-05-23", edicion="francesa")]

    def test_un_vendedor_caro_se_modera_y_se_explica(self):
        out, stats, hist = self.calcula([anuncio("FF-001", 40, vinted(11294218914), edicion="espanola"), *self.otra])
        p = out["FF-001"]
        self.assertEqual((p["k"], p["v"], p["pide"], p["lo"], p["hi"]), ("r", 22, 40, 14, 40))
        self.assertEqual(p["cmp"], [["edicion", 22, "francesa"], ["tienda", 14, "2015"]], "la tienda cuenta una vez, con su ultimo precio")
        self.assertEqual(stats["moderadas"], 1)
        self.assertNotIn("FF-001", hist, "un orientativo no entra en el historial")

    def test_dos_vendedores_o_un_precio_normal_no_se_tocan(self):
        out, *_ = self.calcula([anuncio("FF-001", 40, vinted(11294218914), edicion="espanola"), anuncio("FF-001", 45, vinted(8000000000), edicion="espanola"), *self.otra])
        self.assertEqual((out["FF-001"]["k"], out["FF-001"]["v"], out["FF-001"]["n"]), ("o", 40, 2))
        out, *_ = self.calcula([anuncio("FF-001", 30, vinted(11294218914), edicion="espanola"), *self.otra])
        self.assertEqual((out["FF-001"]["k"], out["FF-001"]["v"], out["FF-001"]["n"]), ("o", 30, 1))
        self.assertEqual(self.calcula([anuncio("FF-001", 40, vinted(1), edicion="espanola")])[0]["FF-001"]["k"], "o", "sin nada con que comparar no se inventa")

    def test_reconoce_al_mismo_vendedor(self):
        casos = {
            "publicados seguidos en Vinted": [anuncio("FF-001", 45, vinted(11294226110), edicion="espanola")],
            "lo dice la nota": [anuncio("FF-001", 45, "https://es.wallapop.com/item/a-1336822783", w="Wallapop", edicion="espanola", nota="posible mismo vendedor que Vinted 11294218914")],
            "mismo precio en dos webs": [anuncio("FF-001", 40, "https://es.wallapop.com/item/a-1336822783", w="Wallapop", edicion="espanola")],
        }
        for nombre, mas in casos.items():
            with self.subTest(nombre):
                p = self.calcula([anuncio("FF-001", 40, vinted(11294218914), edicion="espanola"), *mas, *self.otra])[0]["FF-001"]
                self.assertEqual((p["k"], p["n"], p["v"]), ("r", 1, 22))

    def test_lo_que_paga_una_tienda_es_el_suelo(self):
        p = self.calcula([anuncio("FF-001", 60, vinted(11294218914), edicion="espanola"), *self.otra, anuncio("FF-001", 30, "https://tienda.es/1", w="Tienda", tipo="compra", edicion="espanola")])[0]["FF-001"]
        self.assertEqual((p["k"], p["v"], p["paga"], p["lo"]), ("r", 30, 30, 30))

    def test_modera(self):
        self.assertIsNone(bp.modera(40, []))
        self.assertIsNone(bp.modera(20, [10]), "hasta el doble es normal")
        self.assertEqual(bp.modera(40, [10]), 20)
        self.assertEqual(bp.modera(40, [10], compra=[25, 90]), 25, "ni menos de lo que paga una tienda, ni mas de lo que pide")
        self.assertEqual(bp.modera(5, [.5, .34]), .5)

    def test_se_compara_con_su_rareza_en_su_expansion_sin_contar_al_mismo_vendedor(self):
        sets = [set_obj("GC", serie="ie", n=100, eu=True)]
        cartas = [card(f"GC-00{i}", "GC", f"00{i}", "R") for i in range(1, 7)]
        lejos = [anuncio(f"GC-00{i}", 4, vinted(i * 1_000_000_000)) for i in range(2, 7)]
        p = self.calcula([anuncio("GC-001", 16, vinted(1)), *lejos], cartas, sets)[0]["GC-001"]
        self.assertEqual((p["v"], p["cmp"]), (8, [["expansion", 4, 5]]))
        suyas = [anuncio(f"GC-00{i}", 4, vinted(1000 * i)) for i in range(2, 7)]
        self.assertEqual(self.calcula([anuncio("GC-001", 16, vinted(1)), *suyas], cartas, sets)[0]["GC-001"]["k"], "o")

    def test_estimacion_de_un_coleccionista(self):
        est = {"w": "Coleccionista", "por": "carta", "cartas": "FF-001", "tipo": "estimacion", "precio": 20, "moneda": "EUR", "visto": "2026-12-27", "nota": "según ventas pasadas"}
        caro = anuncio("FF-001", 40, vinted(11294218914), edicion="espanola")
        out, stats, hist = self.calcula([caro, est, {**est, "precio": 9, "visto": "2026-01-01"}])
        p = out["FF-001"]
        self.assertEqual((p["k"], p["v"], p["pide"], p["est"]), ("r", 20, 40, {"d": "2026-12-27", "nota": "según ventas pasadas"}), "manda sobre el anuncio y vale la mas nueva")
        self.assertEqual([(o["k"], o["eur"]) for o in p["obs"]], [("oferta", 40)], "el anuncio se sigue viendo y la estimacion no es un anuncio")
        self.assertEqual((stats["sold"], stats["estimadas"], stats["used"], hist), (0, 1, 1, {}))
        out, *_ = self.calcula([anuncio("FF-001", 12, vinted(5), tipo="venta", vendida="2026-12-01", edicion="espanola"), caro, est])
        self.assertEqual((out["FF-001"]["k"], out["FF-001"]["v"]), ("v", 12), "una venta manda sobre ella")
        self.assertEqual(self.calcula([est])[0]["FF-001"]["v"], 20, "vale tambien sin ningun anuncio")


class UnAnuncioUnaVez(unittest.TestCase):
    def test_clave_anuncio(self):
        for a, b in (("https://www.vinted.es/items/123-mark-evans", "https://www.vinted.fr/items/123"), ("https://www.suruga-ya.jp/product/detail/G6860534", "https://www.suruga-ya.com/en/product/G6860534"),
                     ("https://buyee.jp/item/jdirectitems/auction/e1242011345", "https://auctions.yahoo.co.jp/jp/auction/e1242011345"), ("https://jp.mercari.com/item/m90968462734", "https://buyee.jp/mercari/item/m90968462734?x=1")):
            self.assertEqual(bp.clave_anuncio(a), bp.clave_anuncio(b))
        self.assertNotEqual(bp.clave_anuncio("https://hatatoy.shop/?pid=1"), bp.clave_anuncio("https://hatatoy.shop/?pid=2"))
        self.assertNotEqual(bp.clave_anuncio("https://jp.mercari.com/shops/product/aB1"), bp.clave_anuncio("https://jp.mercari.com/shops/product/aB2"))

    def test_la_pagina_de_busqueda_sobra_si_esta_la_ficha(self):
        jp = {"moneda": "JPY", "tipo": "tienda", "w": "Suruga-ya"}
        ficha = anuncio("IG-08-001", 6000, "https://www.suruga-ya.jp/product/detail/G6860534", **{**jp, "visto": "2026-12-27"})
        busca = anuncio("IG-08-001", 6000, "https://www.suruga-ya.jp/search?category=50108000300", **jp)
        otro = anuncio("IG-08-001", 7000, "https://www.suruga-ya.jp/search?search_word=x", **{**jp, "w": "Suruga-ya (marketplace)"})
        compra = anuncio("IG-08-001", 2400, "https://www.suruga-ya.jp/product/detail/G6860534", **{**jp, "tipo": "compra"})
        ver = lambda *l: sorted(o["orig"] for o in PedirNoEsVender().calcula(list(l), [card("IG-08-001", "IG-08", "001", "LR")], [set_obj("IG-08")])[0]["IG-08-001"]["obs"])
        self.assertEqual(ver(busca, ficha), [6000])
        self.assertEqual(ver(busca), [6000], "si no hay ficha se queda")
        self.assertEqual(ver(busca, ficha, otro, compra), [2400, 6000, 7000], "lo que paga la tienda y lo que vende otro no son repetidos")

    def test_fuentes(self):
        for w, n in (("Suruga-ya (vía Yahoo!ショッピング en el buscador)", "Suruga-ya"), ("Kakaku.com (REALiZE / Rakuten)", "Kakaku"), ("Rakuten (anuncio en resultados de búsqueda)", "Rakuten"), ("item.rakuten.co.jp", "Rakuten"),
                     ("aucview.aucfan.com", "Yahoo! Subastas"), ("Yahoo!オークション", "Yahoo! Subastas"), ("Yahoo!フリマ", "Yahoo! Segunda mano"), ("marktplaats.nl", "Marktplaats"), ("vinted", "Vinted"), ("Una nueva", "Una nueva")):
            self.assertEqual(bp.fuente(w), n)


class AnunciosQueNoCuentan(unittest.TestCase):
    def calcula(self, *l, rar="LR"):
        cartas = [card("IG-08-005", "IG-08", "005", rar), card("IG-08-006", "IG-08", "006", "C")]
        return PedirNoEsVender().calcula(list(l), cartas, [set_obj("IG-08")])

    def test_el_anuncio_muy_barato_se_marca(self):
        venta = anuncio("IG-08-005", 70, vinted(1), tipo="venta", vendida="2026-12-01")
        for seg, motivo in (("media", "dudosa"), ("alta", "barata")):
            p = self.calcula(venta, anuncio("IG-08-005", 5, vinted(9000000000), seguridad=seg))[0]["IG-08-005"]
            self.assertEqual((p["v"], {o["eur"]: o.get("aparte") for o in p["obs"]}), (70, {70: None, 5: motivo}))

    def test_una_puja_abierta_no_es_un_precio_en_ninguna_web(self):
        y = lambda **k: anuncio("IG-08-005", 500, "https://auctions.yahoo.co.jp/jp/auction/x1", w="Yahoo!オークション", moneda="JPY", **k)
        self.assertEqual(self.calcula(y())[0]["IG-08-005"]["motivo"], "solo_subasta")
        self.assertEqual(self.calcula(y(titulo="即決 IG-08 005"))[0]["IG-08-005"]["k"], "o")
        self.assertEqual(self.calcula(y(tipo="venta", vendida="2026-12-01"))[0]["IG-08-005"]["k"], "v")

    def test_reparto_de_lotes(self):
        venta = anuncio("IG-08-005", 17, vinted(1), tipo="venta", vendida="2026-10-08")
        lote = anuncio("IG-08-005 IG-08-006", 6, vinted(9000000000), por="lote", n=12)
        out, stats, _ = self.calcula(venta, anuncio("IG-08-005", .25, vinted(5000000000)), anuncio("IG-08-005", .5, vinted(7000000000)), lote)
        parte = next(o for o in out["IG-08-005"]["obs"] if o["k"] == "lote")
        self.assertLess(parte["eur"], 1, "pesa por lo que vale, no por una venta suelta")
        self.assertEqual(parte["aparte"], "lote", "no aporta nada a una carta con precio propio")
        self.assertEqual(out["IG-08-006"]["k"], "l")
        out, stats, _ = self.calcula(venta, {**lote, "n": None, "nota": "hojas con cartas detras: total desconocido"})
        self.assertEqual((out["IG-08-006"]["k"], stats["drop"]["lote sin total"]), ("r", 1))

    def test_el_orientativo_dice_de_que_grupo_sale(self):
        cartas = [card(f"P-{i:02}", "P", f"{i:02}", "") for i in range(1, 11)]
        out, *_ = PedirNoEsVender().calcula([anuncio(f"P-{i:02}", 4, vinted(i * 1_000_000_000)) for i in range(1, 10)], cartas, [set_obj("P", serie="ie", kind="promo")])
        self.assertEqual((out["P-10"]["k"], out["P-10"]["grupo"]), ("r", "promo"))


class ElevenLicenseIsolation(unittest.TestCase):
    def test_el_orientativos_no_contaminan_tcg_ni_inventan_con_pocos_datos(self):
        sets = [
            set_obj("1-1", serie="ie", n=100),
            set_obj("EL01", serie="el", n=25),
            set_obj("ELG", serie="el", kind="pack", n=6),
        ]
        tcg = [card(f"1-1-{i:03}", "1-1", f"{i:03}", "SR") for i in range(1, 12)]
        el = [card(f"EL01-{i:02}", "EL01", f"{i:02}", "★4") for i in range(1, 12)]
        elg = [card(f"ELG-{i:02}", "ELG", f"{i:02}", "") for i in range(1, 7)]
        lecturas_tcg = {
            "tcg.json": [
                {"w": "vinted", "url": f"https://www.vinted.es/items/t{i}", "precio": 5.0, "moneda": "EUR", "por": "carta", "cartas": f"1-1-{i:03}", "tipo": "venta", "vendida": "2026-12-20", "visto": "2026-12-24"}
                for i in range(1, 10)
            ]
        }
        # Caso 1: pocos datos en EL (3 ventas + pack ELG + 1 tienda inazumacards) -> sin orientativo EL y TCG intacto
        lecturas_el_poco = {
            **lecturas_tcg,
            "el.json": [
                {"w": "vinted", "url": f"https://www.vinted.es/items/e{i}", "precio": 40.0, "moneda": "EUR", "por": "carta", "cartas": f"EL01-{i:02}", "tipo": "venta", "vendida": "2026-12-20", "visto": "2026-12-24"}
                for i in range(1, 4)
            ] + [
                {"w": "inazumacards.store", "url": "https://inazumacards.store/carta/el04", "precio": 2.0, "moneda": "EUR", "por": "carta", "cartas": "EL01-04", "tipo": "tienda", "visto": "2026-12-25"},
                {"w": "au PAY Market", "url": "https://wowma.jp/item/725907234", "precio": 1910, "moneda": "JPY", "jpy": 1910, "por": "lote", "n": 6, "cartas": "ELG-01 ELG-02 ELG-03 ELG-04 ELG-05 ELG-06", "tipo": "tienda", "visto": "2026-12-25"},
            ],
        }
        with tempfile.TemporaryDirectory() as d1, tempfile.TemporaryDirectory() as d2:
            t1 = make_fixture(pathlib.Path(d1), tcg, [sets[0]], lecturas=lecturas_tcg)
            t2 = make_fixture(pathlib.Path(d2), tcg + el + elg, sets, lecturas=lecturas_el_poco)
            out1, *_ = bp.build_prices(data_dir=t1, offline=True, fx_date="2026-12-24", today=dt.date(2026, 12, 25), use_db=False)
            out2, _, refs2, _ = bp.build_prices(data_dir=t2, offline=True, fx_date="2026-12-24", today=dt.date(2026, 12, 25), use_db=False)
            for c in tcg:
                self.assertEqual(out1.get(c["id"]), out2.get(c["id"]), c["id"])
            # El orientativo va por estrellas y no se deja llevar por tres ventas a 40
            self.assertEqual((out2["EL01-10"]["k"], out2["EL01-10"]["v"]), ("r", bp.EL_REFS["normal"]["v"]))
            # El precio de una sola tienda vale si cuadra con el de su rareza
            self.assertEqual(out2["EL01-04"]["k"], "o")
            # Pack ELG reparte por igual
            self.assertEqual(out2["ELG-01"]["k"], "l")
            self.assertAlmostEqual(out2["ELG-01"]["v"], 1.84, places=2)
            self.assertNotIn(("el", "★4"), refs2)


if __name__ == "__main__":
    unittest.main()
