import datetime as dt
import unittest

import busqueda as b

FILA = {"url": "https://jp.mercari.com/item/m24992393914", "titulo": "IG-10 001/065 剣城京介", "fragmento": "4,300円 売り切れ", "precio": 4300, "moneda": "JPY", "cartas": ["IG-10-001"], "codigo_visible": True, "lote": 1, "tipo": "venta", "prueba_venta": "売り切れ", "fecha": "2026-01-29"}
prueba = lambda valores={"IG-10-001": 40}, **o: b.lectura({**FILA, **o}, {"IG-10-001", "IG-10-002"}, valores, "2026-12-27")


class Busqueda(unittest.TestCase):
    def test_buena(self):
        l, no = prueba(); self.assertIsNone(no); self.assertEqual((l["w"], l["tipo"], l["vendida"], l["seguridad"], l["jpy"], l["por"]), ("Mercari Japón", "venta", "2026-01-29", "media", 4300, "carta"))

    def test_fuera(self):
        for o in ({"url": "https://www.vinted.es/"}, {"url": "https://jp.mercari.com/search?keyword=x"}, {"url": "https://www.ebay.es/itm/1234567890"}, {"cartas": ["XX-1"]}, {"cartas": []}, {"precio": 4200}, {"precio": 430}, {"precio": True},
                  {"prueba_venta": ""}, {"tipo": "otro"}, {"moneda": "KRW"}, {"titulo": "firmada por el actor 4,300円"}):
            self.assertIsNone(prueba(**o)[0], o)

    def test_dudosas_no_cuentan(self):
        self.assertEqual(prueba(codigo_visible=False)[0]["seguridad"], "baja"); self.assertEqual(prueba({"IG-10-001": 400})[0]["seguridad"], "baja"); self.assertEqual(prueba({"IG-10-001": 400}, revisado=True)[0]["seguridad"], "media")

    def test_lotes_y_tiendas(self):
        l, _ = prueba(cartas=["IG-10-001", "IG-10-002"], lote=7); self.assertEqual((l["por"], l["n"]), ("lote", 7)); self.assertIs(prueba(fecha="2027-01-01")[0]["vendida"], True)
        s = dict(url="https://www.suruga-ya.jp/product/detail/G6860535"); self.assertEqual(prueba(**s, tipo="oferta", agotada=True)[0]["tipo"], "tienda"); self.assertEqual(prueba(**s, tipo="compra_tienda")[0]["tipo"], "compra")
        self.assertEqual([prueba(**s, tipo="oferta", **o)[0]["seguridad"] for o in ({}, {"agotada": True}, {"codigo_visible": False, "revisado": True})], ["", "media", "media"])

    def test_precio_en_texto(self):
        for t, p in (("25 EUR", 25), ("68,5 EUR", 68.5), ("3,99 €", 3.99), ("¥15,555", 15555), ("2,50 €", 2.5), ("880円", 880)): self.assertTrue(b.con_precio(t, float(p)), t)
        for t, p in (("125 EUR", 25), ("2,50 €", 50), ("1.250 €", 250)): self.assertFalse(b.con_precio(t, float(p)), t)

    def test_une(self):
        v, _ = prueba(); o = {**v, "tipo": "oferta"}; self.assertEqual(b.une([v], [o])[0], [v]); self.assertEqual(b.une([o], [v])[0], [v]); self.assertEqual(b.une([v], [{**v, "seguridad": "baja"}])[0], [v])

    def test_una_al_dia(self):
        ya = dt.datetime(2026, 12, 30, 12); e = {"dia": "2026-12-30", "empezada": "2026-12-30T11:30:00", "hecha": False}
        self.assertIsNone(b.por_que_no({}, ya)); self.assertIsNone(b.por_que_no({**e, "dia": "2026-12-29", "hecha": True}, ya))
        self.assertIn("HECHA", b.por_que_no({**e, "hecha": True}, ya)); self.assertIn("EN MARCHA", b.por_que_no(e, ya))
        self.assertIsNone(b.por_que_no({**e, "empezada": "2026-12-30T09:00:00"}, ya))


if __name__ == "__main__":
    unittest.main()
