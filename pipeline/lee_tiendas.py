"""Vuelve a leer los precios de las tiendas que permiten programas en su robots.txt -> data/lecturas/tienda_*.json

    python -X utf8 pipeline/lee_tiendas.py [--tope 5]

Hoy hatatoy.shop y Card Shop Avalon. Abre las fichas que ya conocemos, una cada dos segundos y diciendo quién es, y apunta el precio y si se ha agotado.
Antes de empezar mira robots.txt: si deja de permitirlo, no lee nada. Si una ficha falla se queda como estaba; con tres fallos seguidos para.
Vinted, Wallapop, eBay y Mercari no están aquí a propósito: sus normas no dejan leerlas con programas. eBay va por su API (ebay_browse.py).
Solo usa la librería estándar.
"""
import argparse, datetime as dt, json, os, pathlib, re, sys, time, urllib.request, urllib.robotparser

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"
AGENTE = "InazumaTracker/1.0 (lector de precios personal)"
TIENDAS = [("tienda_hatatoy.json", "https://hatatoy.shop"), ("tiendas_japon.json", "https://dp00013984.shop-pro.jp")]  # la segunda es Card Shop Avalon
AGOTADA = re.compile(r"SOLD\s*OUT|売り切れ|売切れ|品切れ|在庫切れ", re.I)


def pide(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENTE}), timeout=20) as r:
        return r.read().decode("euc-jp", "replace")


def lee_ficha(html):
    """Precio con impuestos y si está agotada, de los datos que la propia tienda pone en la página. None si no es una ficha."""
    m = re.search(r"var Colorme = (\{.*?\});\s*(?:\n|$|</script>|\()", html)
    if not m: return None
    p = (json.loads(m.group(1)).get("product") or {})
    precio = p.get("sales_price_including_tax")
    if not isinstance(precio, (int, float)) or not 10 <= precio <= 1_000_000: return None
    cesta = re.search(r"<form[^>]*(?:cart|product_form).*?</form>", html, re.S | re.I)
    return {"id": p.get("id"), "jpy": int(precio), "agotada": p.get("stock_num") == 0 or bool(cesta and AGOTADA.search(cesta.group()))}


def repasa(lista, leer, hoy, espera=2.0, tope=None):
    """Pone al día la lista. Devuelve cuántas se han leído y cuántas han cambiado."""
    leidas = cambian = seguidos = 0
    for l in lista[:tope]:
        try: f = lee_ficha(leer(l["url"]))
        except Exception as e: print(f"  {l['url']}: {e}", file=sys.stderr); f = None
        if not f or str(f["id"]) not in l["url"]:
            seguidos += 1
            if seguidos == 3: print("  Tres fallos seguidos: se para.", file=sys.stderr); break
        else:
            seguidos = 0; leidas += 1; nota = re.sub(r"\s*\bAgotada\.", "", l.get("nota") or "").strip()
            if f["agotada"]: nota = f"{nota} Agotada.".strip()
            cambian += f["jpy"] != l.get("jpy") or nota != (l.get("nota") or "").strip()
            l.update(precio=f["jpy"], jpy=f["jpy"], moneda="JPY", visto=hoy, nota=nota)
        time.sleep(espera)
    return leidas, cambian


def main():
    a = argparse.ArgumentParser(); a.add_argument("--tope", type=int); o = a.parse_args()
    for archivo, sitio in TIENDAS:
        r = urllib.robotparser.RobotFileParser(f"{sitio}/robots.txt"); r.parse(pide(f"{sitio}/robots.txt").splitlines())
        ruta = DATA / "lecturas" / archivo; todo = json.loads(ruta.read_text(encoding="utf8")); lista = [l for l in todo if (l.get("url") or "").startswith(sitio + "/?pid=")]
        if not all(r.can_fetch(AGENTE, l["url"]) for l in lista): print(f"{sitio}: su robots.txt ya no lo permite. No se lee."); continue
        leidas, cambian = repasa(lista, pide, dt.date.today().isoformat(), tope=o.tope)
        if leidas:
            tmp = ruta.with_suffix(".tmp"); tmp.write_text(json.dumps(todo, ensure_ascii=False, indent=1) + "\n", encoding="utf8"); os.replace(tmp, ruta)
        print(f"{sitio}: {leidas} de {len(lista)} leídas, {cambian} con cambios")


if __name__ == "__main__":
    main()
