"""Lo que un agente encuentra en buscadores -> data/lecturas/busqueda.json

    python -X utf8 pipeline/busqueda.py prepara [--zona N] [--si-toca]   escribe el encargo del día en data/privado/busqueda/
    python -X utf8 pipeline/busqueda.py mete ARCHIVO.json…   comprueba las filas y añade las buenas

El agente solo lee resultados de buscador: no abre las webs que lo prohíben (reglas en data/privado/busqueda/REGLAS.md, fuera de git).
Una fila entra si trae enlace al anuncio concreto, texto copiado con el precio y una carta del catálogo.
Queda anotada sin contar para el valor («seguridad» baja) si la carta no lleva el código a la vista o si el precio
está muy lejos de lo que ya se sabía, salvo que la fila diga "revisado": true, que solo lo pone una persona o quien repasa.
Con --si-toca no hace nada si la de hoy ya está metida o hay otra en marcha; una a medias se retoma con lo que ya encontró.
Solo usa la librería estándar.
"""
import argparse, datetime as dt, json, os, pathlib, re, sys, urllib.parse

RAIZ = pathlib.Path(__file__).resolve().parent.parent
DATA, SALIDA = RAIZ / "data", RAIZ / "data" / "lecturas" / "busqueda.json"
ESTADO = DATA / "privado" / "busqueda" / "estado.json"
SITIOS = {  # dominio -> (nombre, qué dirección es de un anuncio concreto)
    "vinted.": ("Vinted", r"/items/\d+"), "wallapop.com": ("Wallapop", r"/item/[^/?]+-\d+"), "mercari.com": ("Mercari Japón", r"/items?/m\d+|/shops/product/\w+"),
    "paypayfleamarket.yahoo.co.jp": ("Yahoo!フリマ", r"/item/\w+"), "auctions.yahoo.co.jp": ("Yahoo!オークション", r"/auction/\w+"), "fril.jp": ("Rakuma", r"/\w{20,}"),
    "suruga-ya.": ("Suruga-ya", r"/(?:detail|other|product|kaitori_detail)/[\w-]+"), "magi.camp": ("magi", r"/items/\d+"), "leboncoin.fr": ("Leboncoin", r"/\d{8,}"), "subito.it": ("Subito", r"-\d{6,}"),
    "kleinanzeigen.de": ("Kleinanzeigen", r"/\d{8,}"), "todocoleccion.net": ("Todocolección", r"~x\d+"), "milanuncios.com": ("Milanuncios", r"-\d{6,}\.htm"), "buyee.jp": ("Buyee", r"/item/"),
}
MONEDAS = {"EUR", "JPY", "USD", "GBP"}
FUERA = re.compile(r"\bfirmad|\bsigned|サイン入り|autograf|réplica|replica|proxy|オリカ|fan ?made", re.I)
ZONAS = [
    ("GO japonesas", "cartas japonesas de Inazuma Eleven GO (IG-01 a IG-17, IG-P3 a IG-P5, IG-A3 a IG-A5), sobre todo ventas cerradas: nombre japonés + rareza + 売り切れ / 落札"),
    ("Serie original y Playca", "cartas japonesas de la serie original (1-1 a 3-6, P, P2, R1, R2, Y1 a Y9, IGS) y Playca (EP), en japonés"),
    ("Europeas", "cartas europeas (FF, UTC, GC, FI, S1, S2, TE, FFI) en español, francés, italiano y alemán"),
    ("Eleven License", "Eleven License (EL01 a EL06, ELR, ELP, ELD, ELG, ELX), en japonés y español: «イレブンライセンス» + jugador + 売り切れ"),
    ("Vinted y Wallapop", "anuncios nuevos de Vinted y Wallapop de cualquier carta; en Wallapop da fruto site:es.wallapop.com/item \"inazuma eleven\" con «Referencia» o «Número de serie»"),
]


def sitio(url):
    """Nombre de la web si la dirección es de un anuncio concreto. None si es una portada, una búsqueda, eBay u otra cosa."""
    u = urllib.parse.urlsplit(url or "")
    if u.scheme != "https" or not u.hostname or "ebay." in u.hostname or re.search(r"/(?:search|catalog|s|closedsearch|coleccionismo)(?:/|$)", u.path): return None
    for dom, (nombre, forma) in SITIOS.items():
        if u.hostname == dom or u.hostname.endswith("." + dom) or (dom.endswith(".") and re.search(r"(?:^|\.)" + re.escape(dom), u.hostname)):
            return nombre if re.search(forma, u.path) else None
    return u.hostname.removeprefix("www.") if len(u.path) > 1 or "pid=" in u.query else None


def con_precio(texto, precio):
    """Si el precio sale tal cual en el texto copiado."""
    n = f"{precio:.2f}"; ent, dec = n.split("."); ent = rf"{int(ent[:-3])}[.,\s]?{ent[-3:]}" if len(ent) > 3 else ent
    return bool(re.search(rf"(?<![\d.,]){ent}(?:[.,]{dec.rstrip('0') or '0'}0*)?(?!\d|[.,]\d)", texto))


def lectura(f, cartas, valores, hoy):
    """Una fila del agente -> (lectura, None) o (None, por qué no)."""
    ids = f.get("cartas") or []; precio = f.get("precio"); moneda = (f.get("moneda") or "").upper(); tipo = f.get("tipo"); lote = f.get("lote") or 1
    texto = f"{f.get('titulo') or ''} {f.get('fragmento') or ''}"
    donde = sitio(f.get("url"))
    if not donde: return None, "no enlaza a un anuncio concreto"
    if not ids or any(i not in cartas for i in ids): return None, "carta que no está en el catálogo"
    if not isinstance(precio, (int, float)) or isinstance(precio, bool) or precio <= 0 or moneda not in MONEDAS: return None, "sin precio válido"
    if not con_precio(texto, float(precio)): return None, "el precio no sale en el texto copiado"
    if tipo not in ("venta", "oferta", "compra_tienda") or (tipo == "venta" and not (f.get("prueba_venta") or "").strip()): return None, "venta sin prueba"
    if FUERA.search(f"{texto} {f.get('duda') or ''}"): return None, "firmada o no oficial"
    fecha = f.get("fecha") if re.fullmatch(r"20\d\d-\d\d-\d\d", f.get("fecha") or "") and f["fecha"] <= hoy else None
    uno = len(ids) == 1 and lote == 1; eur = precio / {"EUR": 1, "JPY": 173, "USD": 1.1, "GBP": 0.86}[moneda]
    sabido = valores.get(ids[0]) if uno else None; nota = []; seg = "media"
    if not f.get("revisado"):
        if f.get("codigo_visible") is not True: seg = "baja"; nota.append("La carta se ha deducido: no se ve el código.")
        elif tipo != "compra_tienda" and sabido and not sabido / 6 <= eur <= sabido * 6: seg = "baja"; nota.append("Muy lejos de lo que se sabía: por repasar.")
    if f.get("agotada"): nota.append("Agotada.")
    tienda = donde == "Suruga-ya" or donde not in {n for n, _ in SITIOS.values()}
    if seg == "media" and tipo == "oferta" and tienda and uno and f.get("codigo_visible") is True and not f.get("agotada"): seg = ""  # en tienda, con su código y existencias: puede rebajar una venta
    return {"w": donde, "url": f["url"], "titulo": (f.get("titulo") or "").strip()[:200], "precio": precio, "moneda": moneda, **({"jpy": int(precio)} if moneda == "JPY" else {}), "por": "carta" if uno else "lote", "n": max(lote, len(ids)), "cartas": " ".join(ids),
            "tipo": "compra" if tipo == "compra_tienda" else "tienda" if tipo == "oferta" and tienda else tipo, "vendida": (fecha or True) if tipo == "venta" else None, "visto": hoy, "edicion": f.get("edicion") or "", "estado": "", "envio": None,
            "seguridad": seg, "prueba": "Resultado de buscador, sin abrir la web.", "nota": " ".join(nota), "espejo_de": None}, None


def une(viejas, nuevas):
    """Las nuevas sustituyen a la misma carta del mismo anuncio; una venta no vuelve a ser oferta, ni lo repasado a dudoso."""
    por = {(l["url"], l["cartas"], l["tipo"] == "compra"): l for l in viejas}; suma = cambia = 0
    for l in nuevas:
        k = (l["url"], l["cartas"], l["tipo"] == "compra"); v = por.get(k)
        if v and (v["tipo"] == "venta" != l["tipo"] or (v["seguridad"] != "baja" and l["seguridad"] == "baja" and v["precio"] == l["precio"])): continue
        suma += not v; cambia += bool(v and v["precio"] != l["precio"]); por[k] = l
    return list(por.values()), suma, cambia


def lee(ruta, falta): return json.loads(ruta.read_text(encoding="utf8")) if ruta.exists() else falta
def guarda(ruta, texto):
    ruta.parent.mkdir(parents=True, exist_ok=True); tmp = ruta.with_suffix(".tmp"); tmp.write_text(texto, encoding="utf8", newline="\n"); os.replace(tmp, ruta)


def por_que_no(estado, ahora):
    """Por qué no toca buscar ahora, o None si toca. `estado`: {"dia", "empezada", "hecha"} de la última vez."""
    if estado.get("dia") != ahora.date().isoformat(): return None
    if estado.get("hecha"): return "HECHA: la búsqueda de hoy ya está metida."
    if ahora - dt.datetime.fromisoformat(estado["empezada"]) < dt.timedelta(minutes=70): return "EN MARCHA: hay una búsqueda empezada hace poco."
    return None


def mete(archivos):
    hoy = dt.date.today().isoformat(); cartas = {c["id"] for c in lee(DATA / "app" / "cards.json", [])}
    valores = {k: p["v"] for k, p in lee(DATA / "app" / "prices.json", {}).items() if p.get("v") and p.get("k") != "r"}
    ya = {l.get("url") for f in (DATA / "lecturas").glob("*.json") if f != SALIDA for l in (lambda d: d if isinstance(d, list) else [])(json.loads(f.read_text(encoding="utf8"))) if isinstance(l, dict)}
    nuevas, fuera = [], {}
    for a in archivos:
        for f in json.loads(pathlib.Path(a).read_text(encoding="utf8")):
            l, no = lectura(f, cartas, valores, hoy)
            if l and l["url"] in ya: l, no = None, "ya lo teníamos"
            if l: nuevas.append(l)
            else: fuera[no] = fuera.get(no, 0) + 1; print(f"  fuera ({no}): {f.get('cartas')} {f.get('precio')} {f.get('url')}", file=sys.stderr)
    todas, suma, cambia = une(lee(SALIDA, []), nuevas)
    if nuevas: guarda(SALIDA, json.dumps(todas, ensure_ascii=False, indent=1) + "\n")
    guarda(ESTADO, json.dumps({**lee(ESTADO, {}), "dia": hoy, "hecha": True}))
    print(json.dumps({"nuevas": suma, "cambian": cambia, "ventas": sum(l["tipo"] == "venta" for l in nuevas), "sin_contar": sum(l["seguridad"] == "baja" for l in nuevas), "fuera": fuera}, ensure_ascii=False))


def prepara(zona=None, si_toca=False):
    ahora = dt.datetime.now().replace(microsecond=0); antes = lee(ESTADO, {}); no = si_toca and por_que_no(antes, ahora)
    if no: return print(no)
    retoma = si_toca and antes.get("dia") == ahora.date().isoformat()
    guarda(ESTADO, json.dumps({"dia": ahora.date().isoformat(), "empezada": ahora.isoformat(), "hecha": False}))
    d = DATA / "privado" / "busqueda"; n = (dt.date.today().toordinal() if zona is None else zona) % len(ZONAS); nombre, que = ZONAS[n]
    cartas = lee(DATA / "app" / "cards.json", []); precios = lee(DATA / "app" / "prices.json", {})
    v = lambda c: precios.get(c["id"], {}).get("v") or 0
    guarda(d / "catalogo.txt", "\n".join(f"{c['id']}|{c['name']}|{c.get('jp') or ''}|{v(c) or ''}" for c in cartas))
    guarda(d / "prioridad.txt", "\n".join(f"{c['id']}|{c['name']}|{c.get('jp') or ''}|{v(c)} €|{len(precios[c['id']].get('obs', []))} lecturas" for c in sorted(cartas, key=v, reverse=True)[:80] if v(c)))
    urls = {l.get("url") for f in (DATA / "lecturas").glob("*.json") for l in (lambda x: x if isinstance(x, list) else [])(json.loads(f.read_text(encoding="utf8"))) if isinstance(l, dict) and l.get("url")}
    guarda(d / "ya_vistos.txt", "\n".join(sorted(urls)))
    guarda(d / "zona.txt", f"{nombre}\n{que}\n"); retoma or (d / "encontrado.json").unlink(missing_ok=True); print(f"Zona de hoy: {nombre}. {que}")


if __name__ == "__main__":
    p = argparse.ArgumentParser(); s = p.add_subparsers(dest="que", required=True)
    a = s.add_parser("prepara"); a.add_argument("--zona", type=int); a.add_argument("--si-toca", action="store_true"); b = s.add_parser("mete"); b.add_argument("archivos", nargs="+")
    o = p.parse_args(); prepara(o.zona, o.si_toca) if o.que == "prepara" else mete(o.archivos)
