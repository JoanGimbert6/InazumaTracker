import unittest
import lee_tiendas as t


def ficha(i, precio, stock="null", extra=""):
    return f'<script>\n  var Colorme = {{"page":"product","product":{{"id":{i},"stock_num":{stock},"sales_price_including_tax":{precio}}}}};\n\n</script>{extra}'


class Tiendas(unittest.TestCase):
    def test_ficha(self):
        self.assertEqual(t.lee_ficha(ficha(7, 980)), {"id": 7, "jpy": 980, "agotada": False})
        self.assertTrue(t.lee_ficha(ficha(7, 980, 0))["agotada"]); self.assertTrue(t.lee_ficha(ficha(7, 980, extra="<form action='/cart'>SOLD OUT</form>"))["agotada"])
        self.assertIsNone(t.lee_ficha("<html>404</html>")); self.assertIsNone(t.lee_ficha(ficha(7, 0)))

    def test_repasa(self):
        l = [{"url": f"https://x/?pid={i}", "jpy": 980, "precio": 980, "nota": "Dudosa.", "visto": "2026-01-01"} for i in range(1, 7)]
        paginas = {"1": ficha(1, 500), "2": ficha(2, 980, 0)}
        r = t.repasa(l, lambda u: paginas[u.split("=")[1]], "2026-12-26", 0)
        self.assertEqual(r, (2, 2)); self.assertEqual((l[0]["jpy"], l[0]["visto"], l[0]["nota"]), (500, "2026-12-26", "Dudosa."))
        self.assertEqual(l[1]["nota"], "Dudosa. Agotada."); self.assertEqual(l[2]["visto"], "2026-01-01")
        t.repasa(l[1:2], lambda u: ficha(2, 980, 3), "2026-12-27", 0); self.assertEqual(l[1]["nota"], "Dudosa.")


if __name__ == "__main__":
    unittest.main()
