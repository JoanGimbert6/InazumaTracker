"""Tests unitarios (sin red) para pipeline/ebay_browse.py con respuestas simuladas."""
import datetime as dt
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import ebay_browse as eb
import build_prices as bp


class TestEbayBrowse(unittest.TestCase):
    def _fixture(self, tmp: pathlib.Path):
        app = tmp / "app"
        app.mkdir(parents=True, exist_ok=True)
        (tmp / "lecturas").mkdir(exist_ok=True)
        cards = [
            {"id": "IG-08-005", "set": "IG-08", "num": "005", "name": "Beta", "romaji": "", "jp": "ベータ", "eu": "", "type": "Jugador", "pos": "FW", "attr": "V", "team": "", "rar": "LR", "var": "", "img": [["a/aa/x.png", 1, 200, 280]]},
            {"id": "IG-09-056", "set": "IG-09", "num": "056", "name": "Sunshine Force", "romaji": "", "jp": "サンシャインフォース", "eu": "", "type": "Supertécnica", "pos": "", "attr": "", "team": "", "rar": "R", "var": "", "img": [["a/aa/x.png", 1, 200, 280]]},
            {"id": "2-2-05", "set": "2-2", "num": "05", "name": "Axel Blaze", "romaji": "", "jp": "豪炎寺 修也", "eu": "", "type": "Jugador", "pos": "FW", "attr": "F", "team": "", "rar": "U", "var": "", "img": [["a/aa/x.png", 1, 200, 280]]},
        ]
        sets = [
            {"code": "IG-08", "serie": "go", "name": "IG-08", "kind": "sobre", "prod": "IG-08", "jp": "", "date": "2012-01-01", "n": 68, "eu": False},
            {"code": "IG-09", "serie": "go", "name": "IG-09", "kind": "sobre", "prod": "IG-09", "jp": "", "date": "2012-01-01", "n": 65, "eu": False},
            {"code": "2-2", "serie": "ie", "name": "2-2", "kind": "sobre", "prod": "IE-04", "jp": "", "date": "2009-01-01", "n": 65, "eu": False},
        ]
        (app / "cards.json").write_text(json.dumps(cards, ensure_ascii=False), encoding="utf8")
        (app / "sets.json").write_text(json.dumps(sets, ensure_ascii=False), encoding="utf8")
        return tmp

    def test_disabled_without_credentials(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = self._fixture(pathlib.Path(d))
            called = []
            res = eb.sync_ebay_browse(
                root_dir=tmp,
                data_dir=tmp,
                env={},
                http_fn=lambda *a, **k: called.append(a),
            )
            self.assertFalse(res["enabled"])
            self.assertEqual(called, [])
            self.assertFalse((tmp / "lecturas" / "ebay_api.json").exists())

    def test_simulated_browse_response_filters_and_writes_format(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = self._fixture(pathlib.Path(d))
            (tmp / ".env").write_text("EBAY_CLIENT_ID=fake-id\nEBAY_CLIENT_SECRET=fake-secret\n", encoding="utf8")

            def fake_http(url, *, method="GET", headers=None, data=None, timeout=15):
                if "/oauth2/token" in url:
                    self.assertEqual(method, "POST")
                    return {"access_token": "tok-123", "expires_in": 7200}
                self.assertEqual(headers["Authorization"], "Bearer tok-123")
                return {
                    "itemSummaries": [
                        # Oferta fija valida en GBP
                        {
                            "title": "Inazuma Eleven GO TCG Beta IG-08 005/068",
                            "itemWebUrl": "https://www.ebay.es/itm/111111",
                            "price": {"value": "19.99", "currency": "GBP"},
                            "buyingOptions": ["FIXED_PRICE"],
                            "condition": "Used",
                            "shippingOptions": [{"shippingCost": {"value": "4.50", "currency": "GBP"}}],
                        },
                        # Subasta (solo AUCTION) -> marcada tipo=subasta
                        {
                            "title": "Inazuma Eleven TCG Axel Blaze 2-2 05/65",
                            "itemWebUrl": "https://www.ebay.es/itm/222222",
                            "price": {"value": "5.00", "currency": "EUR"},
                            "buyingOptions": ["AUCTION"],
                            "condition": "Used",
                        },
                        # Denominador incorrecto (056/068 en set de 65) -> descartado
                        {
                            "title": "Inazuma Eleven GO IG-09 056/068",
                            "itemWebUrl": "https://www.ebay.es/itm/333333",
                            "price": {"value": "12.00", "currency": "EUR"},
                            "buyingOptions": ["FIXED_PRICE"],
                        },
                        # Lote -> descartado
                        {
                            "title": "Inazuma Eleven TCG BOX IG-08 005/068",
                            "itemWebUrl": "https://www.ebay.es/itm/444444",
                            "price": {"value": "99.00", "currency": "EUR"},
                            "buyingOptions": ["FIXED_PRICE"],
                        },
                    ]
                }

            res = eb.sync_ebay_browse(
                root_dir=tmp,
                data_dir=tmp,
                queries=["Inazuma Eleven TCG"],
                today=dt.date(2026, 12, 24),
                env={},
                http_fn=fake_http,
            )
            self.assertTrue(res["enabled"])
            self.assertEqual(res["count"], 2)
            rows = json.loads((tmp / "lecturas" / "ebay_api.json").read_text(encoding="utf8"))
            self.assertEqual(len(rows), 2)
            by_url = {r["url"]: r for r in rows}
            r1 = by_url["https://www.ebay.es/itm/111111"]
            self.assertEqual(r1["cartas"], "IG-08-005")
            self.assertEqual(r1["tipo"], "oferta")
            self.assertEqual(r1["moneda"], "GBP")
            self.assertEqual(r1["precio"], 19.99)
            self.assertEqual(r1["envio"], 4.5)
            r2 = by_url["https://www.ebay.es/itm/222222"]
            self.assertEqual(r2["cartas"], "2-2-05")
            self.assertEqual(r2["tipo"], "subasta")
            self.assertEqual(r2["eur"], 5.0)


if __name__ == "__main__":
    unittest.main()
