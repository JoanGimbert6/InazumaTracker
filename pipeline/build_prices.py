"""Convierte anuncios en precios por carta -> data/app/prices.json y data/app/stats.json

1. Identifica la carta por su codigo impreso (set + numero). Sin codigo claro, el anuncio se descarta.
2. Descarta lotes, sobres, cajas y anuncios con mas de una carta. En promos exige ademas el nombre.
3. Precio de cada carta, por este orden:
     v = vendida     mediana de las ventas cerradas (Mercari y eBay), con mas peso a las recientes
     o = en venta    el anuncio abierto mas barato (nadie paga mas que eso)
     l = por lote    su parte del precio de un lote en el que se ha reconocido la carta por la foto
     r = referencia  mediana de su rareza en su serie, solo orientativa
   Un anuncio abierto que solo esta en eBay no fija el precio si hay referencia: varias tiendas piden lo mismo
   por todas sus cartas (20,14 EUR), asi que solo sirve de techo.
4. `data/vistos_eu.txt` y `data/lecturas/*.json` son anuncios leidos uno a uno mirando la foto (eBay, Vinted, Wallapop,
   Buyee y Mercari). No hay recogida automatica de esas webs.
5. Un lote se reparte segun lo que vale cada carta por separado: parte = precio x valor / suma de valores. Las que no
   se han podido reconocer cuentan con el precio tipico de su clase en Espana (dorada, plateada o comun).
Se probo un modelo hedonico (rareza, set, tipo y personaje): MAE 0,366 en log frente a 0,373 de
usar solo la rareza, en validacion cruzada. No compensa y es menos explicable, asi que no esta.
Solo usa la libreria estandar.
"""
import collections, datetime as dt, json, math, pathlib, re, sqlite3, statistics as st, unicodedata, urllib.request

D = pathlib.Path(__file__).parent.parent / "data"
cards = json.loads((D / "app" / "cards.json").read_text(encoding="utf8"))
sets = {s["code"]: s for s in json.loads((D / "app" / "sets.json").read_text(encoding="utf8"))}
by_key = {(c["set"], int(c["num"])): c for c in cards if not c["var"]}
byid = {c["id"]: c for c in cards}
TODAY = dt.date.today()


def fx():
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request("https://api.frankfurter.app/latest?from=EUR&to=JPY,USD", headers={"User-Agent": "price-pipeline/0.1"}), timeout=10))
        return r["rates"]["JPY"], r["rates"]["USD"], r["date"]
    except Exception:
        old = json.loads((D / "app" / "stats.json").read_text(encoding="utf8"))
        return old["jpy"], old.get("usd", 1.17), old["fx_date"]


JPY, USD, FX_DATE = fx()
LOT = re.compile(r"まとめ|セット|引退|\bBOX\b|パック|未開封|スリーブ|デッキ|大量|ファイル|コンプ|選択|色々|各種|\d+\s*枚(?!目)|[xX×]\s*[2-9]|\d+\s*種|プレイマット|風\b|オリジナル|自作|オリカ")
CODES = [
    re.compile(r"\b(EP-P)\s*-?\s*(\d{3})(?!\d)"),
    re.compile(r"\b(IGS|IG|EPD|EPS|EP)\s*-?\s*(\d{2})\s*[- /]?\s*(\d{3})(?!\d)"),
    re.compile(r"(?<![\d-])([123]-[1-6])\s*[- /]?\s*0*(\d{1,3})\s*/\s*\d{2,3}"),
    re.compile(r"\b(R[12])\s*-?\s*(\d{3})(?!\d)"),
    re.compile(r"\b(FFI-?[12]|TE)\s*-\s*(\d{2})(?!\d)"),
    re.compile(r"(?<!EP-)\b(P[2-5]?|A[345]|Y[1-9])\s*-\s*0*(\d{1,3})(?!\d)"),
]


def find_cards(title):
    t = unicodedata.normalize("NFKC", title).replace("ー", "-").replace("−", "-") if re.search(r"\dー\d", title) else unicodedata.normalize("NFKC", title)
    out = set()
    for i, rx in enumerate(CODES):
        for m in rx.finditer(t):
            g = m.groups()
            if i == 1: s, n = f"{g[0]}-{g[1]}", g[2]
            else:
                s, n = g[0], g[1]
                if s.startswith("FFI") and "-" not in s: s = f"FFI-{s[-1]}"
                if s in ("P3", "P4", "P5", "A3", "A4", "A5"): s = "IG-" + s
            if (s, int(n)) in by_key: out.add((s, int(n)))
    return out, t


def norm(s): return re.sub(r"[\s・=＝\-()（）!！?？.。]", "", unicodedata.normalize("NFKC", s or "")).lower()


raw = {}
for l in (D / "raw_mercari.jsonl").read_text(encoding="utf8").splitlines():
    r = json.loads(l)
    if r["sold"] or (TODAY - dt.date.fromisoformat(r["seen"])).days <= 45: raw[r["url"]] = r  # una oferta que ya no se ve no cuenta
raw = list(raw.values())
# Mercari muestra euros con su propio cambio; el minimo de la web (300 JPY) sirve para recuperar los yenes
floor = collections.Counter(float(r["price"][1:].replace(",", "")) for r in raw if r["price"].startswith("€")).most_common()
low = min(p for p, n in floor if n >= 5)
# 300/low solo acota el cambio (los centimos vienen redondeados): se elige el que deja mas precios en decenas exactas de yen
big = [float(r["price"][1:].replace(",", "")) for r in raw if r["price"].startswith("€")]
big = [v for v in big if 4 < v < 80]
lo_r, hi_r = 300 / (low + .005), 300 / (low - .005)
off = lambda k: sum(abs(v * k / 10 - round(v * k / 10)) for v in big)
RATE = min((lo_r + (hi_r - lo_r) * i / 1000 for i in range(1001)), key=off)
drop, obs, rar_seen, checked, mism = collections.Counter(), collections.defaultdict(list), {}, 0, 0
for r in raw:
    v = float(r["price"][1:].replace(",", ""))
    jpy = int(round(v * RATE / 10) * 10) if r["price"].startswith("€") else int(v)
    found, t = find_cards(r["title"])
    if not found: drop["sin código"] += 1; continue
    if len(found) > 1: drop["varias cartas"] += 1; continue
    if LOT.search(t): drop["lote o sellado"] += 1; continue
    if jpy >= 300000 or jpy < 300: drop["precio imposible"] += 1; continue
    c = by_key[found.pop()]
    m = re.search(r"\[([A-Z0-9]{1,3})\]\s*[:：]\s*(.+?)(?:\((.*)\))?$", t)
    if m:
        if m.group(1) in {"C", "U", "R", "SR", "FR", "LR", "IR", "DR", "PR", "XR", "VS"}: rar_seen[c["id"]] = m.group(1).replace("IR", "LR").replace("PR", "P")
        if c["jp"]:
            checked += 1; a, b = norm(m.group(2)), [norm(x) for x in c["jp"].split(" / ")]
            if not any(x and (x in a or a in x) for x in b): mism += 1
    if c["set"][:1] == "P" or c["set"][:4] in ("IG-P", "IG-A"):  # codigos cortos: tambien los usan otros juegos
        parts = [norm(w) for x in c["jp"].split(" / ") for w in re.split(r"[\s・]", x) if len(norm(w)) > 1]
        if not any(w in norm(t) for w in parts): drop["promo dudosa"] += 1; continue
    if re.search(r"パラレル|キラ仕様", t): drop["variante"] += 1; continue
    d = r.get("sold_on") or (dt.date.fromtimestamp(int(r["ts"])).isoformat() if r.get("ts") else None)
    url = "https://jp.mercari.com" + r["url"]
    obs[c["id"]].append({"k": "venta" if r["sold"] else "oferta", "eur": round(jpy / JPY, 2), "orig": jpy, "cur": "JPY", "src": "Mercari Japón", "url": url, "d": d, "seen": r["seen"], "t": r["title"][:90]})

for i, q in rar_seen.items():
    if not byid[i]["rar"]: byid[i]["rar"] = q

# anuncios leidos a mano en eBay, Vinted y Wallapop: fuente|id|precio EUR|vendida el (vacio = en venta)|titulo con el codigo
HAND = re.compile(r"(?<![\w-])(IGS|IG|EPS|EP)-?(\d\d)[ -]0*(\d{1,3})|(?<![\d-])([123]-[1-6]) 0*(\d{1,3})/|\b(R[12]|Y\d|A[345]|P[2-5]?)[ -]0*(\d{1,3})(?!\d)")
SITE = {"ebay": ("eBay", "https://www.ebay.es/itm/"), "vinted": ("Vinted", "https://www.vinted.es/items/"), "wallapop": ("Wallapop", "https://es.wallapop.com/item/")}
hand, HAND_DATE = collections.Counter(), None
for l in (D / "vistos_eu.txt").read_text(encoding="utf8").splitlines():
    if l.startswith("#"): HAND_DATE = re.search(r"\d{4}-\d\d-\d\d", l).group(); continue
    if not l.strip(): continue
    w, ident, eur, sold_on, title = l.split("|"); g = HAND.search(title).groups()
    s_, n_ = (f"{g[0]}-{g[1]}", g[2]) if g[0] else (g[3], g[4]) if g[3] else (("IG-" if g[5] in {"P3", "P4", "P5", "A3", "A4", "A5"} else "") + g[5], g[6])
    c = by_key[(s_, int(n_))]; hand[SITE[w][0]] += 1
    obs[c["id"]].append({"k": "venta" if sold_on else "oferta", "eur": float(eur), "orig": float(eur), "cur": "EUR", "src": SITE[w][0], "url": SITE[w][1] + ident, "d": sold_on or None, "seen": HAND_DATE, "t": title})

# lecturas de anuncios mirando la foto: precio por carta, o lotes que se reparten mas abajo
SITE |= {"mercari": ("Mercari Japón", ""), "buyee": ("Buyee", "")}
lots, seen_urls = [], {o["url"] for v in obs.values() for o in v}
for f in sorted((D / "lecturas").glob("*.json")):
    j = json.loads(f.read_text(encoding="utf8"))
    for l in j["lotes"]:
        src, base = SITE[l["w"]]; url = l.get("url") or base + l["id"]; ids = l["cartas"].split(); sold = l.get("vendida")
        if "jpy" in l: jpy = l["jpy"]
        elif l["w"] == "mercari": jpy = int(round(l["eur"] * RATE / 10) * 10)  # Mercari ensena euros con su propio cambio
        else: jpy = None
        eur = jpy / JPY if jpy else l["eur"] / (USD if l.get("moneda") == "USD" else 1)
        o = {"k": "venta" if sold else "oferta", "eur": round(eur, 2), "orig": jpy or l["eur"], "cur": "JPY" if jpy else l.get("moneda", "EUR"), "src": src, "url": url,
             "d": sold if sold and sold[:2] == "20" else None, "seen": j["visto"], "t": l.get("nota") or ""}
        if ids or l["por"] == "lote": hand[src] += 1
        if l["por"] == "carta":
            for i in ids:
                if l["w"] == "mercari" and url in seen_urls: continue
                obs[i].append(dict(o)); seen_urls.add(url) if len(ids) == 1 and l["w"] == "mercari" else None
        elif ids: lots.append((l, o, ids))

# avisos de usuarios (si existe la base de datos)
db = D / "inazumatracker.db"
if db.exists():
    con = sqlite3.connect(f"file:{db.as_posix()}?mode=ro", uri=True)
    for card, cents, kind, src, url, seen in con.execute("SELECT card, cents, kind, source, url, seen FROM reports"):
        if card in byid: obs[card].append({"k": kind, "eur": cents / 100, "orig": cents / 100, "cur": "EUR", "src": src, "url": url, "d": seen, "seen": seen, "t": "", "u": 1})
    con.close()

# ------- precio
def wmedian(v):  # mediana ponderada: una venta pierde la mitad de su peso cada dos anos. Con solo dos ventas, la media
    w = lambda o: (.5 if o.get("u") else 1) * .5 ** (max((TODAY - dt.date.fromisoformat(o["d"])).days if o["d"] else 365, 0) / 730)
    v = sorted(v, key=lambda o: o["eur"]); half = sum(map(w, v)) / 2; acc = 0
    if len(v) == 2: return sum(w(o) * o["eur"] for o in v) / (2 * half)
    for k, o in enumerate(v):
        acc += w(o)
        if abs(acc - half) < 1e-9 and k + 1 < len(v): return (o["eur"] + v[k + 1]["eur"]) / 2
        if acc > half: return o["eur"]


def group(c): return c["rar"] or {"mazo": "mazo", "promo": "promo", "pack": "mazo"}.get(sets[c["set"]]["kind"], "")


EU = {"FF", "S1"}
spain = json.loads((D / "app" / "espana.json").read_text(encoding="utf8"))
_eu = [x["eur"] for x in spain["tipos"] if x.get("comun")]  # comunes europeas: sueltas y en lote
EU_COMMON = {"k": "r", "v": round(st.median(_eu), 2), "lo": min(_eu), "hi": max(_eu), "n": len(_eu), "eu": 1}
pool = collections.defaultdict(list)
for i, v in obs.items():
    c = byid[i]; sold = [o for o in v if o["k"] == "venta" and not o.get("u")]; ask = [o for o in v if o["k"] == "oferta" and not o.get("u") and o["src"] != "eBay"]
    if c["set"] in EU or not (sold or ask): continue
    x = wmedian(sold) if sold else min(o["eur"] for o in ask)
    pool[(sets[c["set"]]["serie"], group(c))].append(x); pool[("*", group(c))].append(x)
quant = lambda x, q: sorted(x)[min(len(x) - 1, int(len(x) * q))]
out = {}


def reference(c):
    if c["set"] == "S1" or (c["set"] == "FF" and c["rar"] == "C"): return dict(EU_COMMON)
    if c["set"] in EU or c["var"] or not group(c): return None
    x = pool.get((sets[c["set"]]["serie"], group(c)), [])
    if len(x) < 8: x = pool.get(("*", group(c)), [])
    return {"k": "r", "v": round(st.median(x), 2), "lo": round(quant(x, .25), 2), "hi": round(quant(x, .75), 2), "n": len(x)} if len(x) >= 8 else None


# ------- reparto de lotes
TIPO = {g: st.median(x["eur"] for x in spain["tipos"] if x.get("grupo") == n) for g, n in {"dorada": "Doradas", "plateada": "Plateadas", "comun": "Comunes japonesas"}.items()}
clase = lambda c: "dorada" if c["rar"] in {"SR", "LR", "DR", "XR", "FR", "VS", "11R"} else "plateada" if c["rar"] in {"R", "P", "A"} or c["var"] else "comun"


def alone(c):  # lo que vale la carta por separado, sin contar lotes
    v = [o for o in obs.get(c["id"], []) if o["k"] != "lote"]; s = [o for o in v if o["k"] == "venta"]; a = [o["eur"] for o in v if o["k"] == "oferta" and o["src"] != "eBay"]; r = reference(c)
    return wmedian(s) if s else min(a) if a else r["v"] if r else TIPO[clase(c)]


for l, o, ids in lots:
    w = {i: alone(byid[i]) for i in ids}; n = max(l["n"] or len(ids), len(ids)); rest = l.get("resto") or {"comun": n - len(ids)}
    if l.get("copias"): w = {i: x for i, x in w.items()}; rest = {}
    total = sum(w.values()) * (n / len(ids) if l.get("copias") else 1) + sum(TIPO[k] * q for k, q in rest.items())
    for i in ids: obs[i].append({**o, "k": "lote", "eur": round(o["eur"] * w[i] / total, 2), "lote": [o["eur"], n], "vend": o["k"] == "venta"})

FLOOR = round(300 / JPY, 2)
for c in cards:
    v = obs.get(c["id"], [])
    sold = [o for o in v if o["k"] == "venta"]; ask = [o for o in v if o["k"] == "oferta"]
    near = [o for o in ask if o["src"] != "eBay"]; r = reference(c)
    if sold: p = {"k": "v", "v": round(wmedian(sold), 2), "n": len(sold)}
    elif near or (ask and not r and not any(o["k"] == "lote" for o in v)): p = {"k": "o", "v": min(o["eur"] for o in ask), "n": len(ask)}
    elif lot := [o["eur"] for o in v if o["k"] == "lote"]: p = {"k": "l", "v": round(min([st.median(lot), *(o["eur"] for o in ask)]), 2), "n": len(lot)}
    elif r: p = {**r, "v": min([r["v"], *(o["eur"] for o in ask)])}
    else: continue
    if v: p["obs"] = sorted(v, key=lambda o: (o["k"] == "venta", o["d"] or "", o["eur"]), reverse=True)
    out[c["id"]] = p
P = [(o["orig"], byid[i]["rar"]) for i, v in obs.items() for o in v if o["cur"] == "JPY"]
com = [p for p, r in P if r == "C"]
stats = {"updated": TODAY.isoformat(), "jpy": JPY, "usd": USD, "lots": len(lots), "lot_cards": len({i for l in lots for i in l[2]}), "fx_date": FX_DATE, "listings": len(raw), "used": sum(map(len, obs.values())),
         "sold": sum(o["k"] == "venta" for v in obs.values() for o in v), "cards": len(cards), "floor": FLOOR,
         "commons_at_floor": round(100 * sum(p <= 300 for p in com) / max(1, len(com))),
         "hand": dict(hand), "hand_date": HAND_DATE, "sold_by": collections.Counter(o["src"] for v in obs.values() for o in v if o["k"] == "venta"),
         "kinds": collections.Counter(p["k"] for p in out.values()), "drop": dict(drop), "name_checked": checked, "name_mismatch": mism}
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
(D / "app" / "prices.json").write_text(dump(out), encoding="utf8")
(D / "app" / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1), encoding="utf8")
(D / "app" / "cards.json").write_text("[" + ",\n".join(map(dump, cards)) + "]", encoding="utf8")
h = D / "historial"; h.mkdir(exist_ok=True)
(h / f"{TODAY}.json").write_text(dump({i: p["v"] for i, p in out.items() if p["k"] != "r"}), encoding="utf8")
print(json.dumps(stats, ensure_ascii=False)); print("cambio Mercari", round(RATE, 2), "desvio medio en yenes", round(10 * off(RATE) / len(big), 2))
if __name__ == "__main__":
    for i, p in sorted(((i, p) for i, p in out.items() if p["k"] == "v"), key=lambda x: -x[1]["v"])[:16]: print(i, byid[i]["name"], byid[i]["rar"], p["v"], p["n"], [(o["k"][0], o["eur"], o["d"]) for o in p["obs"]][:6])
    print({k: (len(x), round(st.median(x), 2)) for k, x in sorted(pool.items()) if k[0] == "*"})
