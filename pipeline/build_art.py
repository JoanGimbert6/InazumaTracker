"""Jugadores, cartas y color que ilustran cada set -> data/app/arte.json

Los jugadores y el color se eligen a mano en `data/arte_manual.json`. Para cambiar una expansion basta con editar su linea:
  "IG-08": {"tono": "marino", "jugadores": ["(SR) Shindou Takuto", "(PO) Beta", "(T) Fei Rune"], "cartas": ["IG-08-005"]}
Cada jugador es el nombre de un dibujo sin fondo del wiki: "(equipo) Nombre" es el retrato "... sprite (VR).png" y
"DB03-36" es el cuerpo entero "DB03-36 (transparent).png". El segundo de la lista va en el centro.
Si no se ponen cartas se cogen las dos de mejor rareza y mejor escaneo. Avisa si un jugador no sale en ese set.
"""
import json, pathlib, re, urllib.parse, urllib.request

D = pathlib.Path(__file__).parent.parent / "data"
load = lambda f: json.loads((D / f).read_text(encoding="utf8"))
cards, sets, prices, manual = load("app/cards.json"), load("app/sets.json"), load("app/prices.json"), load("arte_manual.json")
API = "https://inazuma-eleven.fandom.com/api.php?"
W = {"DR": 5, "XR": 5, "11R": 5, "LR": 5, "VS": 4, "SR": 4, "FR": 3, "R": 2, "P": 2, "A": 2, "U": 1.2, "C": 1}
PORTADA = ["DB03-34", "DB03-36", "DB03-39"]  # Axel, Mark y Jude


def name(j):
    if re.match(r"DB\d", j): return f"{j} (transparent).png"
    m = re.match(r"(\(.+?\)\)?) ([^(]+?)( \(.+\))?$", j)
    return f"{m[1]} {m[2]} sprite{m[3] or ''} (VR).png"


def files(names):
    out = {}
    for i in range(0, len(names), 50):
        q = urllib.parse.urlencode({"action": "query", "titles": "|".join("File:" + n for n in names[i:i + 50]), "prop": "imageinfo", "iiprop": "url|size", "format": "json", "formatversion": "2"})
        r = json.load(urllib.request.urlopen(urllib.request.Request(API + q, headers={"User-Agent": "card-research/0.1"}), timeout=30))
        for p in r["query"]["pages"]:
            if p.get("imageinfo"):
                f = p["imageinfo"][0]; path, _, cb = f["url"].split("/images/")[1].partition("/revision/latest?cb=")
                out[p["title"][5:]] = [path, int(cb or 0), f["width"], f["height"]]
    return out


art = files(sorted({name(j) for m in manual.values() for j in m.get("jugadores", [])} | {name(j) for j in PORTADA}))
byid, res = {c["id"]: c for c in cards}, {}
for s in sets:
    m, mine = manual.get(s["code"], {}), [c for c in cards if c["set"] == s["code"] and not c["var"]]
    who = {w for c in mine for w in (c["romaji"] or c["name"]).split(" / ")}
    for j in m.get("jugadores", []):
        if name(j) not in art: print("falta el dibujo", s["code"], j)
        elif not s.get("eu") and not j.startswith("DB") and re.sub(r"^\(.+?\)\)? | \(.+\)$", "", j) not in who: print("no sale en el set", s["code"], j)
    ok = [c for c in mine if c["img"] and c["img"][0][2] < c["img"][0][3]]
    val = lambda c: (min(c["img"][0][2], 400), W.get(c["rar"], 1.5), prices.get(c["id"], {}).get("v", 0))
    ids = m.get("cartas") or [c["id"] for c in sorted(ok, key=val, reverse=True)[:2]]
    res[s["code"]] = {"t": m.get("tono", "azul"), "j": [art[name(j)] for j in m.get("jugadores", []) if name(j) in art], "c": [i for i in ids if i in byid]}
res["portada"] = {"t": "azul", "j": [art[name(j)] for j in PORTADA], "c": []}
(D / "app" / "arte.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
print(len(res), "sets,", len(art), "dibujos,", [k for k, r in res.items() if not r["j"] or len(r["c"]) < 2 and k != "portada"], "incompletos")
