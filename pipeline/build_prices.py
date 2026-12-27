"""Convierte anuncios en precios por carta -> data/app/prices.json y data/app/stats.json

1. Identifica la carta por su codigo impreso (set + numero) y comprueba el denominador contra el total del set.
2. Descarta lotes, sobres, cajas, tapetes, variantes y anuncios con mas de una carta. En promos exige ademas el nombre.
3. Precio de cada carta, por este orden:
     v = vendida     mediana de las ventas cerradas (sin danadas ni dispersion extrema), limitada por el anuncio directo mas barato
     o = en venta    el anuncio directo abierto mas barato (sin eBay solo, sin subastas, sin danadas ni baja seguridad)
     l = por lote    su parte del precio de un lote valido en el que se ha reconocido la carta por la foto
     r = referencia  mediana de su rareza en su serie (comunes por precio de lote; sin suelo ni inversiones de rareza)
   Antes de los anuncios manda la estimacion de un coleccionista (`tipo` estimacion, data/lecturas/estimaciones.json), y sobre ella, una venta.
   Pedir no es vender: el mismo vendedor cuenta una vez (`agrupa_vendedores`) y, si solo la pide uno y a mas del doble de lo
   comparable, el valor se modera y pasa a orientativo (`modera`), con `pide` y `cmp` para poder explicarlo.
   Si solo hay anuncios que no fijan precio (solo eBay sin referencia, solo subastas, solo danadas, ventas dispares...),
   la carta queda sin precio pero conserva sus observaciones en `obs`.
4. `data/vistos_eu.txt` y `data/lecturas/*.json` son lecturas manuales (formato antiguo o nuevo con tipo/edicion/seguridad/espejo_de).
5. Un lote se reparte con escala unificada (sin suelo de 300 JPY), usando comunes europeas en lotes europeos y descartando
   lotes con objetos ajenos o relacion precio/suma absurda.
   Los pesos y limites de ese reparto se guardan en `data/app/reparto.json` para que la app (lib/buzon.js) use los mismos.
6. No modifica `data/app/cards.json`. Guarda cambios de divisa por fecha en `data/fx_rates.json` y admite `--offline`.
Solo usa la libreria estandar.
"""
import argparse, collections, datetime as dt, hashlib, json, math, os, pathlib, re, sqlite3, statistics as st, unicodedata, urllib.request

ROOT = pathlib.Path(__file__).parent.parent
DEFAULT_DATA = ROOT / "data"

LOT = re.compile(
    r"まとめ|セット|引退|\bBOX\b|パック|未開封|スリーブ|デッキ|大量|ファイル|コンプ|選択|色々|各種|"
    r"\d+\s*枚(?!目)|[xX×]\s*[2-9]|\d+\s*種|プレイマット|ラバーマット|下敷き|shitajiki|pencil\s*board|"
    r"クリアファイル|キーホルダー|缶バッジ|アクリル|ブロマイド|ポストカード|色紙|カードケース|バインダー|"
    r"ステッカー|シール(?!ド)|風\b|オリジナル|自作|オリカ",
    re.I,
)
VARIANT = re.compile(r"パラレル|キラ仕様|爆熱モードキラ|ホロ仕様|箔押し|シークレット|金箔|銀箔")
DMG = re.compile(
    r"状態\s*[BCＤＣ]|傷あり|傷有|キズ|傷|ジャンク|折れ|汚れ|難あり|プレイ用|ダメージ|イタミ|痛み|"
    r"白かけ|白欠け|スレ|凹み|破れ|\b(?:poor|damaged|heavily\s+played|dañada|rota|doblada)\b",
    re.I,
)
AJENO = re.compile(r"llavero|carpeta|álbum|album|binder|figura|muñeco|peluche|tapete|下敷き|キーホルダー|プレイマット", re.I)
AGOTADO = re.compile(r"agotad[oa]|sin\s+stock|out\s+of\s+stock|sold\s+out|品切れ|売り切れ|在庫切れ|在庫なし", re.I)
TWO_CARD = re.compile(r"(?<!EP-)\b(?:P[2-5]?|A[345]|Y[1-9]|TE|FFI-?[12])\s*-\s*0*\d{1,3}\s*/\s*0*\d{1,3}(?!\d)")

CODES = [
    re.compile(r"\b(EP-P)\s*-?\s*(\d{3})(?!\d)"),
    re.compile(r"\b(IGS|IG|EPD|EPS|EP)\s*-?\s*(\d{2})\s*[- /]?\s*(\d{3})(?!\d)"),
    re.compile(r"\b(EL(?:0[1-6]|[DGP]))\s*-\s*(\d{2})(?!\d)"),
    re.compile(r"(?<![A-Za-z\d-])([123]-[1-6])\s*[- /]?\s*0*(\d{1,3})\s*/\s*\d{2,3}"),
    re.compile(r"\b(R[12])\s*-?\s*(\d{3})(?!\d)"),
    re.compile(r"\b(FFI-?[12]|TE)\s*-\s*(\d{2})(?!\d)"),
    re.compile(r"(?<!EP-)\b(P[2-5]?|A[345]|Y[1-9])\s*-\s*0*(\d{1,3})(?!\d)"),
]
HAND = re.compile(
    r"(?<![\w-])(IGS|IG|EPS|EP)-?(\d\d)[ -]0*(\d{1,3})|"
    r"(?<![A-Za-z\d-])([123]-[1-6]) 0*(\d{1,3})/|"
    r"\b(R[12]|Y\d|A[345]|P[2-5]?)[ -]0*(\d{1,3})(?!\d)"
)
SITE = {"ebay": "https://www.ebay.es/itm/", "vinted": "https://www.vinted.es/items/", "wallapop": "https://es.wallapop.com/item/"}
# Un solo nombre por web, legible en espanol. Las lecturas guardan el original; aqui se juntan. El mercado de cada una esta en MARKETS (lib/data.js).
FUENTES = [(re.compile(rx, re.I), nombre) for rx, nombre in (
    (r"^e-?bay", "eBay"), (r"^vinted", "Vinted"), (r"^wallapop", "Wallapop"), (r"^mercari", "Mercari Japón"), (r"^buyee", "Buyee"),
    (r"^suruga-?ya", "Suruga-ya"), (r"^magi\b", "magi"), (r"^cardmarket", "Cardmarket"), (r"^todocolecci[oó]n", "Todocolección"),
    (r"^kakaku", "Kakaku"), (r"rakuten", "Rakuten"), (r"^(?:rakuma|fril)", "Rakuma"), (r"^(?:au pay|wowma)", "au PAY Market"), (r"^amazon", "Amazon Japón"),
    (r"フリマ|paypayflea", "Yahoo! Segunda mano"), (r"オークション|^yahoo!? auctions?|^yahoo$|aucfan|aucview", "Yahoo! Subastas"), (r"shopping\.yahoo|ショッピング", "Yahoo! Tiendas"),
    (r"^marktplaats", "Marktplaats"), (r"^ultrajeux", "UltraJeux"), (r"^hatatoy", "Hatatoy"), (r"^inazumacards", "Inazuma Cards"), (r"^card shop avalon", "Card Shop Avalon"),
    (r"^torecaneko", "Torecaneko"), (r"^price base", "Price Base"), (r"gertoner", "Gertoner"), (r"^leboncoin", "Leboncoin"), (r"^subito", "Subito"), (r"^kleinanzeigen", "Kleinanzeigen"), (r"^milanuncios", "Milanuncios"),
)]
# Webs de una sola tienda: todos sus anuncios son del mismo vendedor
UNA_TIENDA = {"Suruga-ya", "Hatatoy", "Inazuma Cards", "Card Shop Avalon", "Torecaneko", "Price Base", "UltraJeux", "Gertoner"}
ANUNCIO = [(web, re.compile(rx)) for web, rx in (
    ("vinted", r"vinted\.[a-z.]+/items/(\d+)"), ("wallapop", r"wallapop\.com/item/(?:.*-)?(\d+)$"), ("mercari", r"mercari(?:\.com)?/.*?\b(m\d{6,}|(?<=product/)\w+)"),
    ("yahoo", r"(?:jdirectitems/auction|yahoo\.co\.jp/jp/auction|aucfan\.com/yahoo)/(\w+)"), ("ebay", r"ebay\.[a-z.]+/itm/(\d+)"), ("todocoleccion", r"todocoleccion\.net/.*~x(\d+)"),
    ("suruga", r"suruga-ya\.\w+/(?:en/)?(?:product|kaitori|kaitori_detail)/(?:(?:detail|other|kaitori_detail)/)?(\w+)$"),
)]
LISTADO = re.compile(r"/(?:search|closedsearch|sch|keyword|s)/|[?&](?:search_word|category|brand|keyword|_nkw)=")
# Dos anuncios de cartas publicados casi seguidos son del mismo vendedor: los numeros de Vinted y Wallapop van por orden. Con unos 400
# anuncios repartidos entre 4.000 y 11.000 millones, que dos ajenos caigan tan juntos es muy raro.
SEGUIDOS = {"vinted": 150_000, "wallapop": 5_000}
PARTICULARES = {"Vinted", "Wallapop", "Todocolección", "Milanuncios"}

FR_SETS = {"UTC", "FI", "GC", "S2"}  # solo salieron en frances
EU_SETS = {"FF", "S1"} | FR_SETS
EU_LANGS = {"espanola", "francesa", "italiana", "inglesa"}
LADDERS = {
    "ie": ["C", "U", "R", "SR", "LR"],
    "go": ["C", "R", "FR", "SR", "VS", "DR", "11R", "XR", "LR"],
    "el": ["★1", "★2", "★3", "★4", "★5", "★6"],
}
OCULTAS = re.compile(r"total (?:real|desconocido)|cartas (?:detr[aá]s|tapadas)|otras tapadas", re.I)
LOT_RATIO_MIN = 0.10
LOT_RATIO_MAX = 2.50
DIVERGENCE_RATIO = 2.5
MIN_POOL = 8
# Eleven License: hay pocas lecturas sueltas, asi que el orientativo va por estrellas. Sale de anuncios y tiendas vistos en diciembre de 2026
# y de lo que dice un coleccionista: las normales 1 o 2 euros, las especiales hasta 15 o 20, y las del ramo (ELR) unos 30.
EL_REFS = {"normal": {"k": "r", "v": 2.0, "lo": 1.0, "hi": 4.0}, "★5": {"k": "r", "v": 8.0, "lo": 4.0, "hi": 13.0}, "★6": {"k": "r", "v": 15.0, "lo": 8.0, "hi": 20.0}, "ELR": {"k": "r", "v": 30.0, "lo": 15.0, "hi": 35.0}}
DEFAULT_FX = {"JPY": 173.21, "USD": 1.0695, "GBP": 0.83}


def atomic_write(path: pathlib.Path, text: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf8")
    os.replace(tmp, path)


def norm(s):
    return re.sub(r"[\s・=＝\-()（）!！?？.。]", "", unicodedata.normalize("NFKC", s or "")).lower()


def norm_url(u):
    return (u or "").strip().rstrip("/")


def fuente(w):
    """El nombre con el que se ensena una web. Una desconocida se queda como venga."""
    return next((nombre for rx, nombre in FUENTES if rx.search(w or "")), (w or "").strip() or "Otra web")


def clave_anuncio(url):
    """Un anuncio es el mismo con o sin titulo en la direccion, en otro idioma o visto a traves de Buyee."""
    u = norm_url(url).split("#")[0]
    return next((f"{web}:{m[1]}" for web, rx in ANUNCIO if (m := rx.search(u.split("?")[0]))), u)


def agrupa_vendedores(claves, uniones=()):
    """Junta los anuncios que son del mismo vendedor y devuelve una funcion clave -> vendedor. `uniones` son las parejas que ya se saben."""
    padre = {}

    def raiz(x):
        while x in padre:
            x = padre[x]
        return x

    def une(a, b):
        a, b = raiz(a), raiz(b)
        if a != b:
            padre[a] = b

    for web, salto in SEGUIDOS.items():
        nums = sorted({int(k.split(":")[1]) for k in claves if k.startswith(web + ":")})
        for a, b in zip(nums, nums[1:]):
            if b - a <= salto:
                une(f"{web}:{a}", f"{web}:{b}")
    for a, b in uniones:
        une(a, b)
    return raiz


def medio(vals):
    """El valor del medio. Con un numero par, a medio camino entre los dos centrales en proporcion: entre 10 y 40 son 20, no 25."""
    s = sorted(vals)
    m = len(s) // 2
    return s[m] if len(s) % 2 else math.sqrt(s[m - 1] * s[m])


# Probado con las 74 cartas japonesas que tienen a la vez venta y anuncio: por debajo del doble de lo comparable, el anuncio acierta igual que
# cualquier correccion; a partir del doble (18 cartas), moderarlo reduce el error medio de 1,14 a 0,74 (en logaritmos).
LEJOS = 2.0


def modera(pide, comparables, compra=()):
    """Lo que vale una carta que solo pide un vendedor, o None si lo que pide no se aleja de lo comparable.

    Cada dato cuenta una vez, tambien el del vendedor, y se coge el del medio. Nunca sube de lo que pide ni baja de lo que paga una tienda.
    """
    if not comparables or pide <= LEJOS * medio(comparables):
        return None
    return round(min(pide, max([medio([pide, *comparables]), *(x for x in compra if x <= pide)])), 2)


def normalize_edicion(raw_ed, nota="", titulo=""):
    ed = (raw_ed or "").strip().lower()
    ed = unicodedata.normalize("NFD", ed)
    ed = "".join(ch for ch in ed if unicodedata.category(ch) != "Mn")
    aliases = {
        "jp": "japonesa", "japones": "japonesa", "japonesa": "japonesa", "japanese": "japonesa",
        "es": "espanola", "espanol": "espanola", "espanola": "espanola", "spanish": "espanola",
        "fr": "francesa", "frances": "francesa", "francesa": "francesa", "french": "francesa",
        "it": "italiana", "italiano": "italiana", "italiana": "italiana", "italian": "italiana",
        "en": "inglesa", "ingles": "inglesa", "inglesa": "inglesa", "english": "inglesa",
        "?": "", "": "",
    }
    if ed in aliases:
        ed = aliases[ed]
    if not ed:
        txt = unicodedata.normalize("NFD", f"{nota} {titulo}".lower())
        txt = "".join(ch for ch in txt if unicodedata.category(ch) != "Mn")
        if re.search(r"\b(?:en\s+frances|edicion\s+francesa|francesa?)\b", txt):
            ed = "francesa"
        elif re.search(r"\b(?:en\s+italiano|edicion\s+italiana|italiana?)\b", txt):
            ed = "italiana"
        elif re.search(r"\b(?:en\s+ingles|edicion\s+inglesa)\b", txt):
            ed = "inglesa"
        elif re.search(r"\b(?:edicion\s+espanola|en\s+espanol)\b", txt):
            ed = "espanola"
    return ed or None


def is_wrong_edition(card_is_eu: bool, edicion: str | None, idioma: str | None = None) -> bool:
    if not edicion:
        return False
    if not card_is_eu:
        return edicion in EU_LANGS
    # En cartas europeas (FF/S1), japonesa no corresponde y no se mezclan idiomas distintos con la edicion espanola
    return edicion != ("francesa" if idioma == "fr" else "espanola")


def load_fx(data_dir: pathlib.Path, offline: bool = False, fx_date: str | None = None, fetcher=None):
    cache_path = data_dir / "fx_rates.json"
    cache = json.loads(cache_path.read_text(encoding="utf8")) if cache_path.exists() else {}
    if fx_date and fx_date in cache:
        r = {**DEFAULT_FX, **cache[fx_date]}
        return r, fx_date
    if not offline:
        endpoint = f"https://api.frankfurter.app/{fx_date or 'latest'}?from=EUR&to=JPY,USD,GBP"
        try:
            if fetcher is not None:
                data = fetcher(endpoint)
            else:
                req = urllib.request.Request(endpoint, headers={"User-Agent": "price-pipeline/0.2"})
                data = json.load(urllib.request.urlopen(req, timeout=10))
            rates = {**DEFAULT_FX, **{k: float(v) for k, v in data["rates"].items() if k in ("JPY", "USD", "GBP")}}
            d = data["date"]
            cache[d] = rates
            atomic_write(cache_path, json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=1) + "\n")
            return rates, d
        except Exception:
            pass
    if cache:
        last_d = sorted(cache)[-1]
        return {**DEFAULT_FX, **cache[last_d]}, last_d
    stats_path = data_dir / "app" / "stats.json"
    if stats_path.exists():
        old = json.loads(stats_path.read_text(encoding="utf8"))
        return {"JPY": old.get("jpy", DEFAULT_FX["JPY"]), "USD": old.get("usd", DEFAULT_FX["USD"]), "GBP": old.get("gbp", DEFAULT_FX["GBP"])}, old.get("fx_date", "2026-12-24")
    return dict(DEFAULT_FX), fx_date or "2026-12-24"


def huella_lecturas(data_dir: pathlib.Path) -> str:
    """Huella de las lecturas hechas a mano y del buzon. lib/actualiza.js hace la misma cuenta para saber si hay algo nuevo."""
    d = pathlib.Path(data_dir)
    files = [d / "vistos_eu.txt", *sorted((d / "lecturas").glob("*.json"), key=lambda f: f.name)]
    h = hashlib.sha1()
    for f in files:
        if f.exists():
            h.update(f.name.encode("utf8") + b"\0" + f.read_bytes().replace(b"\r\n", b"\n") + b"\0")
    return h.hexdigest()


def to_eur(amount: float, cur: str, rates: dict) -> float:
    cur = (cur or "EUR").upper()
    if cur == "EUR":
        return float(amount)
    if cur not in rates or not rates[cur]:
        raise ValueError(f"Moneda no soportada: {cur}")
    return float(amount) / float(rates[cur])


def find_cards(title: str, by_key: dict):
    t = unicodedata.normalize("NFKC", title)
    if re.search(r"\dー\d", t):
        t = t.replace("ー", "-").replace("−", "-")
    else:
        t = t.replace("−", "-")
    out = set()
    for i, rx in enumerate(CODES):
        for m in rx.finditer(t):
            g = m.groups()
            if i == 1:
                s, n = f"{g[0]}-{g[1]}", g[2]
            else:
                s, n = g[0], g[1]
                if s.startswith("FFI") and "-" not in s:
                    s = f"FFI-{s[-1]}"
                if s in ("P3", "P4", "P5", "A3", "A4", "A5"):
                    s = "IG-" + s
            if (s, int(n)) in by_key:
                out.add((s, int(n)))
    return out, t


def denom_mismatch(t: str, set_code: str, num: int, sets: dict) -> bool:
    expected = sets[set_code]["n"]
    m = re.search(r"(?<!\d)0*" + str(num) + r"[A-Z]?\s*/\s*0*(\d{2,3})(?!\d)", t)
    if not m:
        return False
    return int(m.group(1)) != expected


def recover_mercari_rate(raw: list, fallback_jpy: float):
    euros = [float(r["price"][1:].replace(",", "")) for r in raw if str(r.get("price", "")).startswith("€")]
    if not euros:
        return fallback_jpy, 0.0
    floor = collections.Counter(euros).most_common()
    cands = [p for p, n in floor if n >= 5]
    if not cands:
        return fallback_jpy, 0.0
    low = min(cands)
    big = [v for v in euros if 4 < v < 80]
    if not big:
        return 300.0 / low, 0.0
    lo_r, hi_r = 300 / (low + 0.005), 300 / (low - 0.005)
    off = lambda k: sum(abs(v * k / 10 - round(v * k / 10)) for v in big)
    rate = min((lo_r + (hi_r - lo_r) * i / 1000 for i in range(1001)), key=off)
    return rate, 10 * off(rate) / len(big)


def is_usable(o: dict) -> bool:
    if o.get("subasta") or o.get("danada") or o.get("espejo_de") or o.get("otra_edicion") or o.get("agotado"):
        return False
    if o.get("seguridad") == "baja":
        return False
    if o.get("tipo") in ("compra", "historico"):
        return False
    return True


def wmedian(v: list, today: dt.date) -> float:
    """Mediana ponderada: una venta pierde la mitad de su peso cada dos anos."""
    def w(o):
        age = max((today - dt.date.fromisoformat(o["d"])).days if o.get("d") else 365, 0)
        return (0.5 if o.get("u") else 1.0) * (0.5 ** (age / 730.0))

    v = sorted(v, key=lambda o: o["eur"])
    ws = [w(o) for o in v]
    total_w = sum(ws)
    if len(v) == 2:
        return sum(wi * o["eur"] for wi, o in zip(ws, v)) / total_w
    half = total_w / 2.0
    acc = 0.0
    for k, (wi, o) in enumerate(zip(ws, v)):
        acc += wi
        if abs(acc - half) < 1e-9 and k + 1 < len(v):
            return (o["eur"] + v[k + 1]["eur"]) / 2.0
        if acc > half:
            return o["eur"]
    return v[-1]["eur"]


def quant(x: list, q: float) -> float:
    s = sorted(x)
    return s[min(len(s) - 1, int(len(s) * q))]


def build_monotonic_refs(pool: dict, jp_common: dict) -> dict:
    """Calcula referencias por (serie, grupo) aplicando regresion isotonica (PAVA) para que no baje al subir de rareza."""
    refs = {}
    for (ser, g), vals in pool.items():
        if ser == "*" or g == "C":
            continue
        if len(vals) >= MIN_POOL:
            refs[(ser, g)] = {
                "k": "r",
                "v": round(st.median(vals), 2),
                "lo": round(quant(vals, 0.25), 2),
                "hi": round(quant(vals, 0.75), 2),
                "n": len(vals),
                "_vals": list(vals),
            }
    # Para rarezas estandar (no mazo/promo), permite fallback a "*" solo si no llega en su serie
    for (_, g), vals in pool.items():
        if g in ("C", "mazo", "promo"):
            continue
        if len(vals) >= MIN_POOL:
            refs[("*", g)] = {
                "k": "r",
                "v": round(st.median(vals), 2),
                "lo": round(quant(vals, 0.25), 2),
                "hi": round(quant(vals, 0.75), 2),
                "n": len(vals),
                "_vals": list(vals),
            }

    for ser, ladder in LADDERS.items():
        # Bloques [rars, vals, fixed_anchor]
        blocks = []
        for g in ladder:
            if g == "C":
                blocks.append(([g], None, jp_common))
            elif (ser, g) in refs:
                blocks.append(([g], list(refs[(ser, g)]["_vals"]), None))
            else:
                continue
            # PAVA: fusiona bloques adyacentes que violen no-decrecimiento
            while len(blocks) >= 2:
                prev_r, prev_v, prev_fix = blocks[-2]
                cur_r, cur_v, cur_fix = blocks[-1]
                pv = prev_fix["v"] if prev_fix else round(st.median(prev_v), 2)
                cv = cur_fix["v"] if cur_fix else round(st.median(cur_v), 2)
                if pv <= cv:
                    break
                if prev_fix is not None:
                    # Nunca bajar el ancla de comunes: eleva el bloque actual al minimo del ancla
                    blocks[-1] = (cur_r, [max(x, pv) for x in cur_v], None)
                    break
                merged = prev_v + cur_v
                blocks[-2] = (prev_r + cur_r, merged, None)
                blocks.pop()
        for rars, vals, fix in blocks:
            if fix is not None:
                continue
            ref_obj = {
                "k": "r",
                "v": round(st.median(vals), 2),
                "lo": round(quant(vals, 0.25), 2),
                "hi": round(quant(vals, 0.75), 2),
                "n": len(vals),
            }
            for g in rars:
                refs[(ser, g)] = dict(ref_obj)
    # Limpia clave interna _vals
    for k in list(refs):
        refs[k].pop("_vals", None)
    return refs


SIN_DANO = re.compile(r"(?:目立った|大きな)?(?:傷|キズ|汚れ|折れ|や|・|、)+(?:は|が|も)?(?:なし|無し|無い|ない|ありません|見当たりません)")
# Tiendas con tarifa propia: sirven de techo, y solo fijan precio si cuadran con la referencia de su rareza.
TIENDAS = {"Hatatoy", "Inazuma Cards"}
TIENDA_RATIO = 2.5


def esta_danada(texto):
    """«Sin arañazos visibles» no es una carta dañada."""
    return bool(DMG.search(SIN_DANO.sub("", texto or "")))


CAP_RATIO = 4.0
CAP_BARATA = 10.0


def tope(venta, ofertas):
    """Anuncio que limita una venta. Si la rebaja a menos de la cuarta parte, hacen falta dos anuncios distintos, salvo en cartas de menos de 10 €."""
    if not ofertas:
        return None
    if venta < CAP_BARATA or venta / max(ofertas[0], 0.01) <= CAP_RATIO:
        return ofertas[0]
    if len(ofertas) > 1 and venta / max(ofertas[1], 0.01) > CAP_RATIO:
        return ofertas[0]
    return next((e for e in ofertas[1:]), None)


def repartir_lote(eur: float, ids: list, pesos: dict, n: int | None, tipos: dict, resto: dict | None = None, copias: bool = False):
    """Parte del precio de un lote que toca a cada carta reconocida, o None si el precio no encaja con las cartas.

    `pesos` es el valor comparable de cada carta: un numero, o una clase de `tipos` si no hay ninguno suyo.
    Las cartas sin reconocer cuentan como comunes. lib/buzon.js hace la misma cuenta y test/reparto_casos.json comprueba las dos.
    """
    w = {i: tipos[pesos[i]] if isinstance(pesos[i], str) else pesos[i] for i in ids}
    n = max(n or len(ids), len(ids))
    if copias:
        total = sum(w.values()) * (n / len(ids))
    else:
        total = sum(w.values()) + sum(tipos[k] * q for k, q in (resto or {"comun": n - len(ids)}).items())
    ratio = eur / total if total > 0 else 0
    if total <= 0 or ratio < LOT_RATIO_MIN or ratio > LOT_RATIO_MAX:
        return None
    return {i: round(eur * w[i] / total, 2) for i in ids}


def parse_lecturas_entries(j, default_seen=None):
    """Acepta tanto {"visto": ..., "lotes": [...]} como una lista JSON directa [...]."""
    if isinstance(j, list):
        return j, default_seen
    return j.get("lotes", []), j.get("visto") or default_seen


def build_prices(
    data_dir: pathlib.Path = DEFAULT_DATA,
    out_dir: pathlib.Path | None = None,
    offline: bool = False,
    fx_date: str | None = None,
    today: dt.date | None = None,
    use_db: bool = True,
    write_outputs: bool = True,
    fetcher=None,
):
    D = pathlib.Path(data_dir)
    OUT = pathlib.Path(out_dir) if out_dir else (D / "app")
    TODAY = today or dt.date.today()
    LECTURAS = huella_lecturas(D)  # antes de leerlas: si cambian a mitad, la siguiente pasada las vera como nuevas

    cards = json.loads((D / "app" / "cards.json").read_text(encoding="utf8"))
    sets = {s["code"]: s for s in json.loads((D / "app" / "sets.json").read_text(encoding="utf8"))}
    spain = json.loads((D / "app" / "espana.json").read_text(encoding="utf8"))
    by_key = {(c["set"], int(c["num"])): c for c in cards if not c["var"]}
    byid = {c["id"]: c for c in cards}

    rates, FX_DATE = load_fx(D, offline=offline, fx_date=fx_date, fetcher=fetcher)
    JPY, USD, GBP = rates["JPY"], rates["USD"], rates["GBP"]
    FLOOR = round(300 / JPY, 2)

    # 1. Mercari raw
    raw = {}
    raw_path = D / "raw_mercari.jsonl"
    if not raw_path.exists() and D == pathlib.Path(__file__).resolve().parent.parent / "data":
        raise SystemExit("Falta data/raw_mercari.jsonl (no esta en git): sin ella se perderian casi todas las ventas. Ejecutalo en la carpeta principal.")
    if raw_path.exists():
        lines = [json.loads(x) for x in raw_path.read_text(encoding="utf8").splitlines() if x.strip()]
        # Un anuncio caduca si la ultima recogida, y no el calendario, ya no lo vio en 45 dias: sin recogida no se pierde nada
        last = max((dt.date.fromisoformat(r["seen"]) for r in lines), default=TODAY)
        for r in lines:
            if r.get("sold") or (last - dt.date.fromisoformat(r["seen"])).days <= 45:
                raw[r["url"]] = r
    raw = list(raw.values())
    RATE, mercari_dev = recover_mercari_rate(raw, JPY)

    drop = collections.Counter()
    obs = collections.defaultdict(list)
    seen_card_urls = set()
    rar_seen = {}
    checked = 0
    mism = 0

    def add_obs(card_id: str, o: dict) -> bool:
        u = o["_a"] = clave_anuncio(o.get("url")) + (" compra" if o.get("tipo") == "compra" else "")
        if o.get("url"):
            key = (card_id, u)
            if key in seen_card_urls:
                # El mismo anuncio leido otra vez: manda la venta y, si no, la lectura mas nueva
                vendida = lambda x: x["k"] == "venta" or bool(x.get("vend"))
                i, prev = next((i, x) for i, x in enumerate(obs[card_id]) if x["_a"] == u)
                if (vendida(o), o.get("seen") or "") > (vendida(prev), prev.get("seen") or ""):
                    obs[card_id][i] = o
                    drop["lectura anterior"] += 1
                    return True
                drop["duplicado url"] += 1
                return False
            seen_card_urls.add(key)
        obs[card_id].append(o)
        return True

    for r in raw:
        v = float(str(r["price"])[1:].replace(",", "")) if str(r["price"]).startswith(("€", "¥")) else float(str(r["price"]).replace(",", ""))
        jpy = int(round(v * RATE / 10) * 10) if str(r["price"]).startswith("€") else int(round(v))
        found, t = find_cards(r["title"], by_key)
        if not found:
            drop["sin código"] += 1
            continue
        if TWO_CARD.search(t) or len(found) > 1:
            drop["varias cartas"] += 1
            continue
        s_code, num = found.pop()
        if denom_mismatch(t, s_code, num, sets):
            drop["denominador incorrecto"] += 1
            continue
        if LOT.search(t):
            drop["lote o sellado"] += 1
            continue
        if jpy >= 300000 or jpy < 300:
            drop["precio imposible"] += 1
            continue
        c = by_key[(s_code, num)]
        if c["set"][:1] == "P" or c["set"][:4] in ("IG-P", "IG-A"):
            parts = [norm(w) for x in c["jp"].split(" / ") for w in re.split(r"[\s・]", x) if len(norm(w)) > 1]
            if not any(w in norm(t) for w in parts):
                drop["promo dudosa"] += 1
                continue
        if VARIANT.search(t):
            drop["variante"] += 1
            continue

        is_dmg = bool(esta_danada(t))
        # rar_seen SOLO despues de TODOS los filtros y en cartas normales (y solo en memoria, nunca reescribe cards.json)
        m = re.search(r"\[([A-Z0-9]{1,3})\]\s*[:：]\s*(.+?)(?:\((.*)\))?$", t)
        if m:
            if not is_dmg and m.group(1) in {"C", "U", "R", "SR", "FR", "LR", "IR", "DR", "PR", "XR", "VS"}:
                rar_seen[c["id"]] = m.group(1).replace("IR", "LR").replace("PR", "P")
            if c["jp"]:
                checked += 1
                a, b = norm(m.group(2)), [norm(x) for x in c["jp"].split(" / ")]
                if not any(x and (x in a or a in x) for x in b):
                    mism += 1

        # Punto 9: nunca usar ts de la miniatura como fecha de venta
        d = r.get("sold_on") or None
        url = r["url"] if r["url"].startswith("http") else "https://jp.mercari.com" + r["url"]
        entry = {
            "k": "venta" if r["sold"] else "oferta",
            "eur": round(jpy / JPY, 2),
            "orig": jpy,
            "cur": "JPY",
            "src": "Mercari Japón",
            "url": url,
            "d": d,
            "seen": r["seen"],
            "t": r["title"][:90],
        }
        if jpy <= 300:
            entry["suelo"] = True
        if is_dmg:
            entry["danada"] = True
        add_obs(c["id"], entry)

    # Rareza efectiva solo en memoria (no muta `cards` ni escribe `cards.json`)
    eff_rar = {c["id"]: c["rar"] or rar_seen.get(c["id"], "") for c in cards}

    # Pre-lee mapa de espejo_de de data/lecturas/*.json para aplicarlo aunque la URL entrara antes por vistos_eu.txt
    lecturas_dir = D / "lecturas"
    lectura_files = sorted(lecturas_dir.glob("*.json")) if lecturas_dir.exists() else []
    parsed_lecturas = []
    mirror_by_url = {}
    uniones = []
    for f in lectura_files:
        j = json.loads(f.read_text(encoding="utf8"))
        entries, file_seen = parse_lecturas_entries(j, TODAY.isoformat())
        parsed_lecturas.append((f.name, entries, file_seen))
        for l in entries:
            w_key = (l.get("w") or "").strip().lower()
            url = l.get("url") or (SITE.get(w_key, "") + str(l.get("id", "")))
            if l.get("espejo_de") and url:
                mirror_by_url[clave_anuncio(url)] = l["espejo_de"]
                uniones.append((clave_anuncio(url), clave_anuncio(l["espejo_de"])))
            if m := re.search(r"mismo vendedor que (Vinted|Wallapop) (\d+)", l.get("nota") or ""):
                uniones.append((clave_anuncio(url), f"{m[1].lower()}:{m[2]}"))

    # 2. vistos_eu.txt
    hand = collections.Counter()
    HAND_DATE = None
    vistos_path = D / "vistos_eu.txt"
    if vistos_path.exists():
        for line in vistos_path.read_text(encoding="utf8").splitlines():
            if line.startswith("#"):
                md = re.search(r"\d{4}-\d\d-\d\d", line)
                if md:
                    HAND_DATE = md.group()
                continue
            if not line.strip():
                continue
            w, ident, eur_s, sold_on, title = line.split("|")
            m = HAND.search(title)
            if not m:
                continue
            g = m.groups()
            s_, n_ = (
                (f"{g[0]}-{g[1]}", g[2])
                if g[0]
                else (g[3], g[4])
                if g[3]
                else (("IG-" if g[5] in {"P3", "P4", "P5", "A3", "A4", "A5"} else "") + g[5], g[6])
            )
            if (s_, int(n_)) not in by_key:
                continue
            c = by_key[(s_, int(n_))]
            src, url = fuente(w), SITE[w] + ident
            entry = {
                "k": "venta" if sold_on else "oferta",
                "eur": float(eur_s),
                "orig": float(eur_s),
                "cur": "EUR",
                "src": src,
                "url": url,
                "d": sold_on or None,
                "seen": HAND_DATE or TODAY.isoformat(),
                "t": title,
            }
            if esta_danada(title):
                entry["danada"] = True
            if clave_anuncio(url) in mirror_by_url:
                entry["espejo_de"] = mirror_by_url[clave_anuncio(url)]
            if add_obs(c["id"], entry):
                hand[src] += 1

    # 3. data/lecturas/*.json (formato antiguo y FORMATO.md)
    lots = []
    estimas = {}
    for _fn, entries, file_seen in parsed_lecturas:
        for l in entries:
            w_raw = (l.get("w") or "").strip()
            w_key = w_raw.lower()
            src = fuente(w_raw)
            url = l.get("url") or (SITE.get(w_key, "") + str(l.get("id", "")))
            ids = [i for i in (l.get("cartas") or "").split() if i in byid]
            por = l.get("por") or "carta"
            seen_d = l.get("visto") or file_seen or TODAY.isoformat()
            titulo = l.get("titulo") or ""
            nota = l.get("nota") or ""
            estado = l.get("estado") or ""
            text_t = (titulo or nota)[:90]
            all_txt = f"{titulo} {estado} {nota}"

            # Moneda y precio original
            moneda = (l.get("moneda") or "").upper()
            jpy = None
            if "jpy" in l and l["jpy"] is not None:
                jpy = int(round(float(l["jpy"])))
                orig, cur = jpy, "JPY"
                eur = jpy / JPY
            elif "precio" in l and l["precio"] is not None:
                cur = moneda or "EUR"
                orig = int(round(float(l["precio"]))) if cur == "JPY" else float(l["precio"])
                if w_key == "mercari" and cur == "EUR":
                    jpy = int(round(float(l["precio"]) * RATE / 10) * 10)
                    orig, cur = jpy, "JPY"
                    eur = jpy / JPY
                else:
                    eur = to_eur(orig, cur, rates)
            elif "eur" in l and l["eur"] is not None:
                if w_key == "mercari" and not moneda:
                    jpy = int(round(float(l["eur"]) * RATE / 10) * 10)
                    orig, cur = jpy, "JPY"
                    eur = jpy / JPY
                else:
                    cur = moneda or "EUR"
                    orig = float(l["eur"])
                    eur = to_eur(orig, cur, rates)
            else:
                continue

            # Tipo (venta, oferta, subasta, tienda, compra, historico) + deteccion automatica subastas Buyee
            raw_tipo = (l.get("tipo") or "").strip().lower()
            if raw_tipo == "estimacion":  # la opinion de un coleccionista: ni anuncio ni venta. Vale la mas nueva
                for cid in ids:
                    if seen_d >= estimas.get(cid, {}).get("d", ""):
                        estimas[cid] = {"v": round(eur, 2), "d": seen_d, "nota": nota}
                continue
            sold_raw = l.get("vendida")
            vendida = raw_tipo == "venta" if raw_tipo else bool(sold_raw)
            is_auction = (
                raw_tipo == "subasta"
                or bool(l.get("subasta"))
                or "jdirectitems/auction" in (url or "")
                # Abierta es una puja, se vea en Buyee o en Yahoo!, salvo que tenga precio fijo (即決)
                or ("auctions.yahoo.co.jp" in (url or "") and not vendida and raw_tipo != "tienda" and "即決" not in all_txt)
            )
            kind = "venta" if vendida and not is_auction else "oferta"
            is_agotado = raw_tipo == "tienda" and bool(AGOTADO.search(all_txt))
            is_dmg = bool(esta_danada(all_txt))
            ed = normalize_edicion(l.get("edicion"), nota, titulo)
            seg = (l.get("seguridad") or "").strip().lower()
            espejo = l.get("espejo_de") or mirror_by_url.get(clave_anuncio(url))

            d_val = None
            if isinstance(sold_raw, str) and re.match(r"^\d{4}-\d\d-\d\d$", sold_raw):
                d_val = sold_raw

            base_o = {
                "k": kind,
                "eur": round(eur, 2),
                "orig": orig,
                "cur": cur,
                "src": src,
                "url": url,
                "d": d_val,
                "seen": seen_d,
                "t": text_t,
            }
            if src == "Mercari Japón" and cur == "JPY" and orig <= 300:
                base_o["suelo"] = True
            if is_auction:
                base_o["subasta"] = True
            if is_dmg:
                base_o["danada"] = True
            if is_agotado:
                base_o["agotado"] = True
            if raw_tipo in ("compra", "historico"):
                base_o["tipo"] = raw_tipo
            if seg == "baja":
                base_o["seguridad"] = "baja"
            elif seg == "media":
                base_o["seguridad"] = "media"
            if src == "Suruga-ya" and "marketplace" in w_key:
                base_o["_ajena"] = True  # la vende otro dentro de su web
            if espejo:
                base_o["espejo_de"] = espejo
            if ed:
                base_o["edicion"] = ed

            if por == "carta":
                added_any = False
                for cid in ids:
                    o = dict(base_o)
                    if is_wrong_edition(sets[byid[cid]["set"]]["eu"], ed, sets[byid[cid]["set"]].get("idioma")):
                        o["otra_edicion"] = True
                    if add_obs(cid, o):
                        added_any = True
                if added_any:
                    hand[src] += 1
            elif por == "lote":
                if ids:
                    lots.append((l, base_o, ids, all_txt, ed))
                    if not espejo:
                        hand[src] += 1
                else:
                    if not espejo:
                        hand[src] += 1

    # 4. Avisos de usuarios (opcional, solo lectura)
    if use_db:
        db = D / "inazumatracker.db"
        if db.exists():
            con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
            for card, cents, kind, src, url, seen in con.execute("SELECT card, cents, kind, source, url, seen FROM reports"):
                if card in byid:
                    add_obs(
                        card,
                        {
                            "k": kind,
                            "eur": cents / 100,
                            "orig": cents / 100,
                            "cur": "EUR",
                            "src": fuente(src),
                            "url": url,
                            "d": seen,
                            "seen": seen,
                            "t": "",
                            "u": 1,
                        },
                    )
            con.close()

    # Lo leido en una pagina de resultados sobra si esta la ficha del mismo anuncio: misma web y mismo precio, o misma tienda y lectura mas nueva
    dominio = lambda o: "/".join(o["url"].split("/")[:3])
    for i, v in obs.items():
        fichas = [o for o in v if o.get("url") and not LISTADO.search(o["url"])]
        def sobra(o):
            return o.get("url") and LISTADO.search(o["url"]) and any(
                x["src"] == o["src"] and x["k"] == o["k"] and x.get("tipo") == o.get("tipo") and x.get("_ajena") == o.get("_ajena")
                and (x["orig"] == o["orig"] or (x["src"] in UNA_TIENDA and dominio(x) == dominio(o) and x["seen"] >= o["seen"])) for x in fichas)
        obs[i] = [o for o in v if not sobra(o)]
        drop["duplicado url"] += len(v) - len(obs[i])

    raiz = agrupa_vendedores({o["_a"] for v in obs.values() for o in v} | {clave_anuncio(o["url"]) for _, o, *_ in lots}, uniones)

    def vendedor(o):
        if o["src"] in UNA_TIENDA and not o.get("_ajena"):
            return o["src"]
        if m := re.search(r"(?:item\.rakuten\.co\.jp|store\.shopping\.yahoo\.co\.jp)/([a-z-]+)", o.get("url") or ""):
            return "Suruga-ya" if m[1].startswith(("surugaya", "suruga-ya")) else m[1].strip("-")
        return raiz(o["_a"]) if o.get("url") else id(o)

    def por_vendedor(ofertas):
        """El anuncio mas barato de cada vendedor. La misma carta al mismo precio en dos webs de particulares, desde 5 €, tambien es uno solo."""
        r = {}
        for o in sorted(ofertas, key=lambda o: o["eur"]):
            igual = next((k for k, x in r.items() if o["eur"] >= 5 and x["eur"] == o["eur"] and x["src"] != o["src"] and {x["src"], o["src"]} <= PARTICULARES), None)
            r.setdefault(igual or vendedor(o), o)
        return r

    # 5. Referencias por rareza (comunes por lote, sin suelo, monotonicas)
    def group(c):
        r = eff_rar[c["id"]]
        return r or {"mazo": "mazo", "promo": "P", "pack": "mazo"}.get(sets[c["set"]]["kind"], "")

    spain_tipos = [x for x in spain["tipos"] if not x.get("espejo_de")]
    _eu = [x["eur"] for x in spain_tipos if x.get("comun")]
    _jp_c = [x["eur"] for x in spain_tipos if x.get("grupo") == "Comunes japonesas"]
    EU_COMMON = {"k": "r", "v": round(st.median(_eu), 2), "lo": min(_eu), "hi": max(_eu), "n": len(_eu), "eu": 1}
    JP_COMMON = {"k": "r", "v": round(st.median(_jp_c), 2), "lo": min(_jp_c), "hi": max(_jp_c), "n": len(_jp_c), "lote_ref": 1}

    pool = collections.defaultdict(list)
    for i, v in obs.items():
        c = byid[i]
        if c["set"] in EU_SETS or c["var"]:
            continue
        g = group(c)
        if not g or g == "C":
            continue
        ok = [o for o in v if is_usable(o) and not o.get("suelo") and not o.get("u") and o["k"] != "lote"]
        sold = [o for o in ok if o["k"] == "venta"]
        ask = [o for o in ok if o["k"] == "oferta" and o["src"] != "eBay" and o["src"] not in TIENDAS]
        if len(sold) == 2:
            vals = sorted(o["eur"] for o in sold)
            if vals[1] / max(vals[0], 0.01) >= DIVERGENCE_RATIO:
                sold = []
        if not (sold or ask):
            continue
        x = wmedian(sold, TODAY) if sold else min(o["eur"] for o in ask)
        ser = sets[c["set"]]["serie"]
        pool[(ser, g)].append(x)
        if ser != "el":
            pool[("*", g)].append(x)

    refs = build_monotonic_refs(pool, JP_COMMON)
    # Francesas: lo que se pide por las raras y las superraras, sin contar las secretas
    fr_pool = collections.defaultdict(list)
    for i, v in obs.items():
        c = byid[i]
        if c["set"] in FR_SETS and not c["var"]:
            ask = [o["eur"] for o in v if is_usable(o) and o["k"] in ("oferta", "venta")]
            if ask:
                fr_pool[c["rar"]].append(min(ask))
    FR_REFS = {g: {"k": "r", "v": round(st.median(x), 2), "lo": round(quant(x, 0.25), 2), "hi": round(quant(x, 0.75), 2), "n": len(x)}
               for g, x in fr_pool.items() if g in ("R", "SR") and len(x) >= MIN_POOL}

    def reference(c):
        ser = sets[c["set"]]["serie"]
        if ser == "el":
            if c["var"]:
                return None
            g = "ELR" if c["set"] == "ELR" else c["rar"] if c["rar"] in ("★5", "★6") else "normal" if c["rar"] else None
            return dict(EL_REFS[g]) if g else None
        r = eff_rar[c["id"]]
        if c["set"] == "S1" or (c["set"] in EU_SETS and r == "C"):
            return dict(EU_COMMON)
        if c["set"] in FR_SETS and not c["var"] and r in FR_REFS:
            return dict(FR_REFS[r])
        if c["set"] in EU_SETS or c["var"]:
            return None
        g = group(c)
        if not g:
            return None
        if g == "C":
            return dict(JP_COMMON)
        ref = refs.get((ser, g))
        if ref is None and g not in ("mazo", "promo"):
            ref = refs.get(("*", g))
        return dict(ref) if ref else None

    # 6. Reparto de lotes con escala unificada y filtros de calidad
    TIPO_JP = {
        g: st.median(x["eur"] for x in spain_tipos if x.get("grupo") == n)
        for g, n in {"dorada": "Doradas", "plateada": "Plateadas", "comun": "Comunes japonesas"}.items()
    }
    TIPO_EU = {**TIPO_JP, "comun": EU_COMMON["v"]}

    def clase(c):
        r = eff_rar[c["id"]]
        if sets[c["set"]]["serie"] == "el":
            if r in {"★5", "★6"}:
                return "dorada"
            if r == "★4" or c["set"] in {"ELD", "ELG", "ELP"} or c["var"]:
                return "plateada"
            return "comun"
        if r in {"SR", "LR", "DR", "XR", "FR", "VS", "11R"}:
            return "dorada"
        if r in {"R", "P", "A"} or c["var"]:
            return "plateada"
        return "comun"

    # 7. Precio que sale de las ventas y anuncios de la propia carta
    def directo(c, v):
        """(precio, vendedor si solo hay uno). El precio es None si nada de lo visto lo fija."""
        sold = [o for o in v if o["k"] == "venta"]
        ask = [o for o in v if o["k"] == "oferta"]
        r = reference(c)
        near = por_vendedor(o for o in ask if o["src"] != "eBay" and (o["src"] not in TIENDAS or not r or o["eur"] <= TIENDA_RATIO * r["v"]))
        firm = [o for o in ask if o.get("seguridad") != "media"]
        direct_cap = min((o["eur"] for o in ask), default=None)
        sv = sorted(o["eur"] for o in sold)
        if len(sv) == 2 and sv[1] / max(sv[0], 0.01) >= DIVERGENCE_RATIO:
            if not near or direct_cap > sv[1]:
                return {"lo": round(sv[0], 2), "hi": round(sv[1], 2), "motivo": "ventas_dispares"}, None
        elif sold:
            val = round(wmedian(sold, TODAY), 2)
            p = {"k": "v", "v": val, "n": len(sold)}
            limite = tope(val, sorted({o["_a"]: o["eur"] for o in firm}.values()))
            if limite is not None and val > limite:
                p["v"] = p["tope_oferta"] = round(limite, 2)
            if p["v"] <= FLOOR + 0.01 and any(o.get("suelo") for o in sold):
                p["suelo"] = True
            return p, None
        if not near:
            return None, None
        val = round(direct_cap, 2)
        p = {"k": "o", "v": val, "n": len(near)}
        if val <= FLOOR + 0.01 and any(o.get("suelo") and o["eur"] <= val + 0.01 for o in ask):
            p["suelo"] = True
        return p, next(iter(near)) if len(near) == 1 else None

    grupo = lambda c: (c["set"], c["var"], group(c))
    hermanas = collections.defaultdict(list)
    for c in cards:
        p, quien = directo(c, [o for o in obs.get(c["id"], []) if is_usable(o)])
        if p and p.get("k"):
            hermanas[grupo(c)].append((c["id"], p["v"], quien))

    def comparables(c, quien):
        """Con que se puede comparar lo que pide un vendedor: [que es, euros, detalle]. Un dato por fuente y nunca del mismo vendedor."""
        v = [o for o in obs.get(c["id"], []) if o["k"] == "oferta" and o["src"] != "eBay"]
        limpia = lambda o, *menos: is_usable({k: x for k, x in o.items() if k not in menos})
        r = []
        otras = {}
        for k, o in por_vendedor(o for o in v if o.get("otra_edicion") and o.get("edicion") in EU_LANGS and limpia(o, "otra_edicion")).items():
            if k != quien and sets[c["set"]]["eu"]:
                otras.setdefault(o["edicion"], []).append(o["eur"])
        r += [["edicion", round(medio(x), 2), ed] for ed, x in otras.items()]
        viejas = {}
        for o in sorted((o for o in v if o.get("tipo") == "historico" and limpia(o, "tipo", "otra_edicion")), key=lambda o: o["d"] or ""):
            viejas[o["src"]] = ["tienda", o["eur"], (o["d"] or "")[:4]]
        for o in v:
            if o.get("agotado") and limpia(o, "agotado"):
                viejas[o["src"]] = ["agotada", o["eur"], o["src"]]
        r += [x for k, x in viejas.items() if k != quien]
        ella = [x for i, x, q in hermanas[grupo(c)] if i != c["id"] and (q is None or q != quien)]
        ref = None if c["var"] else reference(c)
        if len(ella) >= 4:
            r.append(["expansion", round(medio(ella), 2), len(ella)])
        elif ref:
            r.append(["rareza", ref["v"], ref.get("n")])
        return r

    def precio(c, v):
        """El precio propio ya moderado: si solo la pide un vendedor y se aleja de lo comparable, pasa a orientativo."""
        p, quien = directo(c, v)
        if c["id"] in estimas and not any(o["k"] == "venta" for o in v):
            e = estimas[c["id"]]
            pide = min((o["eur"] for o in v if o["k"] == "oferta" and o["src"] != "eBay"), default=None)
            return {"k": "r", "v": e["v"], "est": {"d": e["d"], "nota": e["nota"]}, **({"pide": pide} if pide else {}), "cmp": comparables(c, quien)}
        if quien:
            comp = comparables(c, quien)
            compra = [o["eur"] for o in obs.get(c["id"], []) if o.get("tipo") == "compra" and o.get("seguridad") != "baja" and not o.get("danada")]
            val = modera(p["v"], [x[1] for x in comp], compra)
            if val is not None and val < p["v"]:
                paga = max((x for x in compra if x <= p["v"]), default=0)
                return {"k": "r", "v": val, "lo": max(paga, min(x[1] for x in comp)), "hi": p["v"], "n": 1, "pide": p["v"], **({"paga": paga} if paga else {}), "cmp": comp}
        return p

    def alone(c) -> float | str:
        """Valor comparable de la carta para repartir un lote (el suyo, sin suelo de Mercari), o su clase si no hay ninguno."""
        v = [o for o in obs.get(c["id"], []) if is_usable(o) and not o.get("suelo") and o["k"] != "lote"]
        p = precio(c, v)
        if p and p.get("k"):
            # Una sola venta muy por encima de lo comparable no se lleva medio lote
            comp = [x[1] for x in comparables(c, None)] if p["k"] == "v" and p["n"] == 1 else []
            return modera(p["v"], comp) or p["v"]
        r = reference(c)
        return r["v"] if r else clase(c)

    REPARTO = {
        "min": LOT_RATIO_MIN, "max": LOT_RATIO_MAX, "ajeno": AJENO.pattern, "danada": DMG.pattern,
        "tipos": {"jp": TIPO_JP, "eu": TIPO_EU}, "pesos": {c["id"]: alone(c) for c in cards},
    }
    used_lots = 0
    lot_card_ids = set()
    for l, o, ids, all_txt, ed in lots:
        if o.get("espejo_de"):
            drop["lote espejo"] += 1
            continue
        if not is_usable(o):
            drop["lote no usable"] += 1
            continue
        if not l.get("n") and OCULTAS.search(l.get("nota") or ""):
            drop["lote sin total"] += 1  # hay cartas tapadas: no se sabe entre cuantas se reparte
            continue
        if l.get("ajeno") or AJENO.search(all_txt):
            drop["lote con objetos ajenos"] += 1
            continue
        is_eu_lot = all(sets[byid[i]["set"]]["eu"] for i in ids)
        if any(is_wrong_edition(sets[byid[i]["set"]]["eu"], ed, sets[byid[i]["set"]].get("idioma")) for i in ids):
            drop["lote otra edición"] += 1
            continue
        n = max(l.get("n") or len(ids), len(ids))
        partes = repartir_lote(o["eur"], ids, {i: alone(byid[i]) for i in ids}, n, TIPO_EU if is_eu_lot else TIPO_JP, l.get("resto"), bool(l.get("copias")))
        if partes is None:
            drop["lote relación absurda"] += 1
            continue
        used_lots += 1
        for i in ids:
            lote_obs = {**o, "k": "lote", "eur": partes[i], "lote": [o["eur"], n], "vend": o["k"] == "venta"}
            if add_obs(i, lote_obs):
                lot_card_ids.add(i)

    # 8. Precio final por carta
    out = {}
    for c in cards:
        v_all = obs.get(c["id"], [])
        v_ok = [o for o in v_all if is_usable(o)]
        ask = [o for o in v_ok if o["k"] == "oferta"]
        lot = [o for o in v_ok if o["k"] == "lote"]
        r = reference(c)
        direct_cap = min((o["eur"] for o in ask), default=None)
        p = precio(c, v_ok)
        if p:
            for o in lot:
                o["aparte"] = "lote"  # su parte sale del precio que ya tiene la carta: no aporta nada
            if p.get("k") == "v":
                for o in ask:
                    if o["eur"] < p["v"] - 0.005:
                        o["aparte"] = "dudosa" if o.get("seguridad") == "media" else "barata"  # tope() no la usa: que no salga como valida
        elif lot:
            val = round(min([st.median(o["eur"] for o in lot), *([direct_cap] if direct_cap is not None else [])]), 2)
            p = {"k": "l", "v": val, "n": len(lot)}
        elif r:
            val = round(min([r["v"], *([direct_cap] if direct_cap is not None else [])]), 2)
            p = {**r, "v": val}
            if not c["rar"] and sets[c["set"]]["serie"] != "el":
                p["grupo"] = group(c) if eff_rar[c["id"]] else sets[c["set"]]["kind"]
        elif v_all:
            # Punto 4 y regla general: sin precio fijo, pero ensenando los anuncios vistos
            if ask:
                motivo = "solo_ebay" if any(o["src"] == "eBay" for o in ask) else "solo_tienda"
            elif any(o.get("subasta") for o in v_all):
                motivo = "solo_subasta"
            elif any(o.get("danada") for o in v_all):
                motivo = "danada"
            elif any(o.get("otra_edicion") for o in v_all):
                motivo = "otra_edicion"
            elif any(o.get("seguridad") == "baja" for o in v_all):
                motivo = "seguridad_baja"
            else:
                motivo = "solo_referencia_externa"
            p = {"motivo": motivo}
        else:
            continue

        if v_all:
            p["obs"] = sorted(({k: x for k, x in o.items() if k[0] != "_"} for o in v_all), key=lambda o: (is_usable(o), o["k"] == "venta", o["d"] or "", o["eur"]), reverse=True)
        out[c["id"]] = p

    vend = collections.Counter(o["src"] for v in obs.values() for o in v if o["k"] == "venta" and is_usable(o))
    P = [(o["orig"], eff_rar[i]) for i, v in obs.items() for o in v if o["cur"] == "JPY" and is_usable(o)]
    com = [p for p, r in P if r == "C"]
    stats = {
        "updated": TODAY.isoformat(),
        "read": max((o["seen"] for v in obs.values() for o in v if is_usable(o) and o.get("seen")), default=None),
        "lecturas": LECTURAS,
        "jpy": JPY,
        "usd": USD,
        "gbp": GBP,
        "lots": used_lots,
        "lot_cards": len(lot_card_ids),
        "fx_date": FX_DATE,
        "listings": len(raw),
        "used": sum(map(len, obs.values())),
        "sold": sum(o["k"] == "venta" and is_usable(o) for v in obs.values() for o in v),
        "cards": len(cards),
        "floor": FLOOR,
        "commons_at_floor": round(100 * sum(p <= 300 for p in com) / max(1, len(com))),
        "hand": dict(hand),
        "hand_date": HAND_DATE,
        "fuentes": {s: [n, vend[s]] for s, n in collections.Counter(o["src"] for v in obs.values() for o in v if o["k"] != "lote").most_common()},
        "sold_by": dict(vend),
        "kinds": dict(collections.Counter(p["k"] for p in out.values() if p.get("k"))),
        "moderadas": sum("pide" in p and "est" not in p for p in out.values()),
        "estimadas": sum("est" in p for p in out.values()),
        "obs_without_price": sum(1 for p in out.values() if not p.get("k") and p.get("obs")),
        "drop": dict(drop),
        "name_checked": checked,
        "name_mismatch": mism,
    }

    if write_outputs:
        dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
        atomic_write(OUT / "prices.json", dump(out))
        atomic_write(OUT / "reparto.json", dump(REPARTO))
        atomic_write(OUT / "stats.json", json.dumps(stats, ensure_ascii=False, indent=1) + "\n")
        # Punto 7: NO se escribe cards.json
        h = D / "historial" if out_dir is None else (OUT / "historial")
        # [valor, tipo, ultima lectura]: el tipo distingue una subida de un cambio de anuncio a venta, y la fecha,
        # un precio leido de nuevo de otro que solo se repite. Las orientativas no se guardan.
        read = lambda p: max((o["seen"] for o in p.get("obs", []) if is_usable(o) and o.get("seen")), default=None)
        atomic_write(h / f"{TODAY}.json", dump({i: [p["v"], "o" if p.get("tope_oferta") else p["k"], read(p)] for i, p in out.items() if p.get("k") and p["k"] != "r"}))

    return out, stats, refs, (RATE, mercari_dev)


def main():
    ap = argparse.ArgumentParser(description="Construye data/app/prices.json y data/app/stats.json")
    ap.add_argument("--data-dir", default=str(DEFAULT_DATA))
    ap.add_argument("--out-dir", default=None)
    ap.add_argument("--offline", action="store_true", help="No consulta la red para el cambio de divisa")
    ap.add_argument("--fx-date", default=None, help="Fecha YYYY-MM-DD para fijar el cambio de divisa")
    ap.add_argument("--today", default=None, help="Fecha YYYY-MM-DD usada como hoy")
    ap.add_argument("--no-db", action="store_true", help="Ignora data/inazumatracker.db")
    args = ap.parse_args()

    today = dt.date.fromisoformat(args.today) if args.today else dt.date.today()
    out, stats, refs, (rate, dev) = build_prices(
        data_dir=pathlib.Path(args.data_dir),
        out_dir=pathlib.Path(args.out_dir) if args.out_dir else None,
        offline=args.offline,
        fx_date=args.fx_date,
        today=today,
        use_db=not args.no_db,
        write_outputs=True,
    )
    print(json.dumps(stats, ensure_ascii=False))
    print("cambio Mercari", round(rate, 2), "desvio medio en yenes", round(dev, 2))
    print("referencias:", {f"{s}:{g}": (r["n"], r["v"]) for (s, g), r in sorted(refs.items()) if s != "*"})


if __name__ == "__main__":
    main()
