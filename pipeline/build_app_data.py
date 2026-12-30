"""Junta catalogo + nombres de sets en espanol -> data/app/{cards,sets}.json"""
import json, pathlib, re
D = pathlib.Path(__file__).parent.parent / "data"
raw = json.loads((D / "catalog_raw.json").read_text(encoding="utf8"))
pages = json.loads((D / "wiki" / "pages.json").read_text(encoding="utf8"))
M = {m: i for i, m in enumerate("january february march april may june july august september october november december".split(), 1)}

# codigo: (serie, nombre en espanol, tipo, etiqueta del producto)
S = {
 "FF": ("ie", "Football Frontier, edición europea", "sobre", "FF"), "S1": ("ie", "Mazo inicial Football Frontier, edición europea", "mazo", "S1"),
 "1-1": ("ie", "Football Frontier", "sobre", "IE-01"), "1-2": ("ie", "Football Frontier", "sobre", "IE-02"),
 "2-1": ("ie", "La amenaza invasora", "sobre", "IE-03"), "2-2": ("ie", "La amenaza invasora", "sobre", "IE-04"),
 "2-3": ("ie", "La amenaza invasora", "sobre", "IE-05"), "2-4": ("ie", "La amenaza invasora", "sobre", "IE-06"),
 "3-1": ("ie", "Rumbo al mundial: Inazuma Japón", "sobre", "IE-07"), "3-2": ("ie", "Rumbo al mundial: el FFI", "sobre", "IE-08"),
 "3-3": ("ie", "Rumbo al mundial: Fire Dragon", "sobre", "IE-09"), "3-4": ("ie", "Rumbo al mundial: nuevos rivales", "sobre", "IE-10"),
 "3-5": ("ie", "Rumbo al mundial: más allá del tiempo", "sobre", "IE-11"), "3-6": ("ie", "Rumbo al mundial: la gran final", "sobre", "IE-12"),
 "R1": ("ie", "Selection Pack 1: Football Frontier", "sobre", "IER-01"), "R2": ("ie", "Selection Pack 2: la amenaza invasora", "sobre", "IER-02"),
 "Y1": ("ie", "Kick-Off Starter Set", "mazo", "IES-01"), "Y2": ("ie", "All Stars: Raimon campeón", "mazo", "IES-02"),
 "Y3": ("ie", "All Stars: los rivales", "mazo", "IES-03"), "Y4": ("ie", "All Stars: el nuevo Raimon", "mazo", "IES-04"),
 "Y5": ("ie", "All Stars: Academia Alius", "mazo", "IES-05"), "Y6": ("ie", "Reversible: Raimon y Emperadores Oscuros", "mazo", "IES-06"),
 "Y7": ("ie", "All Stars del FFI: Inazuma Japón", "mazo", "IES-07"), "Y8": ("ie", "Random All Stars: Spark", "mazo", "IES-08"),
 "Y9": ("ie", "Random All Stars: Bomber", "mazo", "IES-09"),
 "TE": ("ie", "Técnica definitiva: La Tierra", "pack", "TE"), "FFI-1": ("ie", "Potencias mundiales: fase asiática", "pack", "FFI-1"),
 "FFI-2": ("ie", "Supertécnicas combinadas de Inazuma Japón", "pack", "FFI-2"),
 "P": ("ie", "Promos", "promo", "P"), "P2": ("ie", "Promos", "promo", "P2"),
 "IG-00": ("go", "Aires nuevos en el Raimon", "sobre", "IG-00"), "IG-01": ("go", "Camino Imperial: lazos de revolución", "sobre", "IG-01"),
 "IG-02": ("go", "Camino Imperial: doce espíritus", "sobre", "IG-02"), "IG-03": ("go", "Lazos definitivos: Shine", "sobre", "IG-03"),
 "IG-04": ("go", "Lazos definitivos: Dark", "sobre", "IG-04"), "IG-05": ("go", "Camino Imperial: Arion contra Sol", "sobre", "IG-05"),
 "IG-06": ("go", "Inazuma Generation", "sobre", "IG-06"), "IG-07": ("go", "Chrono Stones: Keshin Armed", "sobre", "IG-07"),
 "IG-08": ("go", "Chrono Stones: más allá del tiempo", "sobre", "IG-08"), "IG-09": ("go", "Chrono Stones: Neppuu", "sobre", "IG-09"),
 "IG-10": ("go", "Chrono Stones: Raimei", "sobre", "IG-10"), "IG-11": ("go", "Selection Pack: Inazuma Golden V", "sobre", "IG-11"),
 "IG-12": ("go", "Chrono Stones: Ragnarok", "sobre", "IG-12"), "IG-13": ("go", "Inazuma Generation 2", "sobre", "IG-13"),
 "IG-14": ("go", "Galaxy: el nuevo Inazuma Japón", "sobre", "IG-14"), "IG-15": ("go", "Galaxy: Earth Eleven", "sobre", "IG-15"),
 "IG-16": ("go", "Galaxy: Soul Strike", "sobre", "IG-16"), "IG-17": ("go", "Galaxy: Inazuma Best Eleven", "sobre", "IG-17"),
 "IGS-01": ("go", "Starter: Arion y Victor", "mazo", "IGS-01"), "IGS-02": ("go", "Starter: Arion y Riccardo", "mazo", "IGS-02"),
 "IGS-03": ("go", "Best Eleven: Raimon y Royal Academy", "mazo", "IGS-03"), "IGS-04": ("go", "Best Eleven 2: Quinto Sector", "mazo", "IGS-04"),
 "IGS-05": ("go", "Start Box: Raimon All Stars", "mazo", "IGS-05"), "IGS-06": ("go", "Raimon contra Raimon", "mazo", "IGS-06"),
 "IGS-07": ("go", "Starter: Mixi Max", "mazo", "IGS-07"), "IGS-08": ("go", "Starter: Keshin Armed", "mazo", "IGS-08"),
 "IGS-09": ("go", "Triple mazo: gran duelo final", "mazo", "IGS-09"), "IGS-10": ("go", "Memorial Box, 5.º aniversario", "mazo", "IGS-10"),
 "IGS-11": ("go", "Kick-Off: nuevo Inazuma Japón", "mazo", "IGS-11"), "IGS-12": ("go", "Kick-Off: el Raimon más fuerte", "mazo", "IGS-12"),
 **{f"IG-P{i}": ("go", "Promos GO", "promo", f"P{i}") for i in (3, 4, 5)}, **{f"IG-A{i}": ("go", "Promos GO", "promo", f"A{i}") for i in (3, 4, 5)},
 "EP-01": ("ep", "Playca: Balance de Ares", "sobre", "EP-01"), "EP-02": ("ep", "Playca: Balance de Ares", "sobre", "EP-02"),
 "EP-03": ("ep", "Playca: Balance de Ares", "sobre", "EP-03"), "EP-04": ("ep", "Playca: Sello de Orión", "sobre", "EP-04"),
 "EP-05": ("ep", "Playca: Sello de Orión", "sobre", "EP-05"), "EP-06": ("ep", "Playca: Sello de Orión", "sobre", "EP-06"),
 "EPD-01": ("ep", "Playca: mazo Raimon", "mazo", "EPD-01"), "EPD-02": ("ep", "Playca: mazo Seisho", "mazo", "EPD-02"),
 "EPD-03": ("ep", "Playca: mazo Outei Tsukinomiya y Royal Academy", "mazo", "EPD-03"), "EPD-04": ("ep", "Playca: Inazuma Japón DX", "mazo", "EPD-04"),
 "EPS-01": ("ep", "Playca: Inazuma Japón, Bond", "pack", "EPS-01"), "EPS-02": ("ep", "Playca: Inazuma Japón, Zenith", "pack", "EPS-02"),
 "EPS-03": ("ep", "Playca: 10 VS 10", "pack", "EPS-03"), "EP-P": ("ep", "Playca, promos", "promo", "EP-P"),
}
# El codigo ya dice el numero, asi que el nombre no lo repite. Los de antes se guardan para que buscarlos siga funcionando.
ANTES = {"1-1": "Football Frontier, parte 1",
 "1-2": "Football Frontier, parte 2",
 "2-1": "La amenaza invasora, parte 1",
 "2-2": "La amenaza invasora, parte 2",
 "2-3": "La amenaza invasora, parte 3",
 "2-4": "La amenaza invasora, parte 4",
 "3-1": "Rumbo al mundial 1: Inazuma Japón",
 "3-2": "Rumbo al mundial 2: el FFI",
 "3-3": "Rumbo al mundial 3: Fire Dragon",
 "3-4": "Rumbo al mundial 4: nuevos rivales",
 "3-5": "Rumbo al mundial 5: más allá del tiempo",
 "3-6": "Rumbo al mundial 6: la gran final",
 "P": "Promos, primera tanda",
 "P2": "Promos, segunda tanda",
 "IG-00": "Parte 0: aires nuevos en el Raimon",
 "IG-01": "Camino Imperial 1: lazos de revolución",
 "IG-02": "Camino Imperial 2: doce espíritus",
 "IG-05": "Camino Imperial 3: Arion contra Sol",
 "IG-07": "Chrono Stones 1: Keshin Armed",
 "IG-08": "Chrono Stones 2: más allá del tiempo",
 "IG-09": "Chrono Stones 3: Neppuu",
 "IG-10": "Chrono Stones 4: Raimei",
 "IG-12": "Chrono Stones 5: Ragnarok",
 "IG-14": "Galaxy 1: el nuevo Inazuma Japón",
 "IG-15": "Galaxy 2: Earth Eleven",
 "IG-16": "Galaxy 3: Soul Strike",
 "IG-17": "Galaxy 4: Inazuma Best Eleven",
 "IG-P3": "Promos GO, P3",
 "IG-P4": "Promos GO, P4",
 "IG-P5": "Promos GO, P5",
 "IG-A3": "Promos GO, A3",
 "IG-A4": "Promos GO, A4",
 "IG-A5": "Promos GO, A5",
 "EP-01": "Playca: Balance de Ares 1",
 "EP-02": "Playca: Balance de Ares 2",
 "EP-03": "Playca: Balance de Ares 3",
 "EP-04": "Playca: Sello de Orión 1",
 "EP-05": "Playca: Sello de Orión 2",
 "EP-06": "Playca: Sello de Orión 3",
 "EPD-01": "Playca, mazo 1",
 "EPD-02": "Playca, mazo 2",
 "EPD-03": "Playca, mazo 3"}
index = "\n".join(pages[k] for k in ("Inazuma Eleven Trading Card Game", "Inazuma Eleven GO Trading Card Game", "Inazuma Eleven: Eleven Playca"))
dates, jps = {}, {}
for row in re.split(r"\n\|-", index):
    code = re.search(r"\n!\s*((?:IES|IER|IE|IGS|IG|EPD|EPS|EP|TE|FFI)-?\d*)", row)
    d = re.search(r"(" + "|".join(M) + r")\s+(\d+)\w*,?\s+(\d{4})", row, re.I)
    j = re.search(r"'''<br>\(([^)]*)\)", row)
    if code:
        if d: dates[code.group(1)] = f"{d.group(3)}-{M[d.group(1).lower()]:02}-{int(d.group(2)):02}"
        if j: jps[code.group(1)] = j.group(1)
sets, order = [], list(S)
for c in order:
    n = len({int(x["num"]) for x in raw if x["set"] == c})  # las variantes comparten numero
    ser, name, kind, prod = S[c]
    sets.append({"code": c, "serie": ser, "name": name, **({"antes": ANTES[c]} if c in ANTES else {}), "kind": kind, "prod": prod, "jp": jps.get(prod, ""), "date": dates.get(prod), "n": n, "eu": c in ("FF", "S1")})
missing = {x["set"] for x in raw} - set(S)
assert not missing, missing

RAR = {"LR": "LR", "11R": "11R"}
clean = lambda s: "" if not s or "{{" in s else re.sub(r"<[^>]+>|\[\[|\]\]", "", s).strip()
IMG = re.compile(r"images/([0-9a-f]/[0-9a-f]{2}/.+?)/revision/latest\?cb=(\d+)")
cards = []
for x in raw:
    n = x["names"][0] if x["names"] else {}
    j = lambda k, sep=" / ": sep.join(dict.fromkeys(filter(None, (clean(y.get(k)) for y in x["names"]))))
    en, jp, eu, es = j("en"), j("jp"), j("eu"), j("es")
    es, eu, en = (re.sub(r"\s*\((?:anime|games?|manga)[^)]*\)", "", x_ or "") for x_ in (es, eu, en))
    name = es or eu or en or f"Carta {x['set']} {x['num']}"
    imgs = []
    for u, w, h in x["img"]:
        m = IMG.search(u); imgs.append([m.group(1), int(m.group(2)), w, h])
    cards.append({"id": x["id"], "set": x["set"], "num": x["num"], "name": name, "romaji": en if en != name else "", "jp": jp, "eu": eu if eu not in (name, en) else "",
                  "type": x["type"], "pos": x["pos"], "attr": "".join(dict.fromkeys(x["attr"])), "team": x["team"], "rar": RAR.get(x["rar"], x["rar"]), "var": x["var"], "img": imgs})
leidos = dict(l.split("	") for l in (D / "tipos_leidos.tsv").read_text(encoding="utf8").splitlines() if l and l[0] != "#")
for c in cards:
    if c["type"] == "Jugador": c["type"] = leidos.get(c["id"], c["type"])
# Cartas sin numero impreso, que la wiki no recoge. Llevan el 000, que las pone delante en su expansion
SIN_NUMERO = [{"id": "IG-P4-000", "set": "IG-P4", "num": "000", "name": "Carné del Raimon en blanco", "romaji": "", "jp": "マイ学生証カード", "eu": "",
               "type": "", "pos": "", "attr": "", "team": "Raimon", "rar": "P", "var": "", "img": [], "sinNumero": True}]  # venia con los carnes P4-022 a P4-029
for x in SIN_NUMERO:
    cards.insert(next(k for k, c in enumerate(cards) if c["set"] == x["set"]), x)
import build_eleven_license as el_mod
if el_mod.WIKI_PATH.exists():
    el_sets, el_cards, _ = el_mod.build_el_data(cards)
    sets.extend(el_sets)
    cards.extend(el_cards)
import build_francesas as fr_mod
fr_sets, fr_cards = fr_mod.build(cards)
i = next(k for k, s in enumerate(sets) if s["code"] == "S1") + 1
sets[i:i] = fr_sets  # detras de las otras europeas
cards.extend(fr_cards)
(D / "app").mkdir(exist_ok=True)
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(",", ":"))
(D / "app" / "cards.json").write_text("[" + ",\n".join(map(dump, cards)) + "]", encoding="utf8")
(D / "app" / "sets.json").write_text("[" + ",\n".join(map(dump, sets)) + "]", encoding="utf8")
print(len(cards), "cartas,", len(sets), "sets; sin fecha:", [s["code"] for s in sets if not s["date"]])
for i in (0, 25, 600, 2000, 3900): print(dump(cards[i]))
bad = [c["id"] for c in cards if re.search(r"[{}\[\]<>]|PAGENAME", c["name"] + c["jp"] + c["eu"] + c["romaji"])]
print("nombres raros:", len(bad), [(i, next(c for c in cards if c["id"] == i)["name"]) for i in bad[:8]])
