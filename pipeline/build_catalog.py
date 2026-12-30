"""Convierte los volcados del wiki (data/wiki) en data/catalog.json."""
import collections, json, pathlib, re
D = pathlib.Path(__file__).parent.parent / "data"
W = D / "wiki"
load = lambda n: json.loads((W / n).read_text(encoding="utf8"))
pages, sandbox, usage, names = load("pages.json"), load("sandbox.json"), load("usage.json"), load("names.json")

TYPES = {"goalkeeper": "Portero", "field": "Inicial", "starting": "Inicial", "level": "Reserva", "reserve": "Reserva",
         "hissatsu tactic": "Táctica", "hissatsu": "Supertécnica", "super": "Supertécnica", "keshin technique": "Técnica de espíritu",
         "keshin": "Espíritu guerrero", "kehin": "Espíritu guerrero", "soul": "Técnica de tótem", "staff": "Staff", "coach": "Entrenador", "item": "Objeto"}
ATTR = {"Hotblooded": "F", "Gale": "V", "Organized": "E", "Specialized": "T", "Lightning": "R"}


def cells(row):
    out = []
    for l in row.split("\n"):
        if l and l[0] in "|!" and not l.startswith(("|}", "|-", "{|")):
            out.append(l[1:])
        elif out and l.strip() and not l.startswith(("{|", "|}", "=")):
            out[-1] += "\n" + l
    return out


def rows(text):
    for m in re.finditer(r"\{\|.*?\n\|\}", text, re.S):
        t = m.group(0)
        if "Card name" not in t:
            continue
        rr = re.split(r"\n\|-[^\n]*", t)
        head = [re.sub(r"^.*\|", "", c).strip() for c in cells(rr[0])]
        span = {}
        for r in rr[1:]:
            cs, k, o = cells(r), 0, []
            if not cs:
                continue
            for col in range(len(head)):
                if span.get(col, [0])[0] > 0:
                    span[col][0] -= 1; o.append(span[col][1]); continue
                c = cs[k] if k < len(cs) else ""; k += 1
                a = re.match(r"\s*((?:rowspan|colspan|style|class|width)[^|\[\]{}]*)\|(.*)$", c, re.S)
                if a:
                    s = re.search(r'rowspan\s*=\s*"?(\d+)', a.group(1)); c = a.group(2)
                    if s: span[col] = [int(s.group(1)) - 1, c]
                o.append(c.strip())
            yield dict(zip(head, o))


def field(w, k):
    m = re.search(r"\n\s*\|\s*" + k + r"\s*=\s*(.*?)(?=\n\s*\||\n?\}\})", w, re.S)
    if not m: return ""
    v = re.sub(r"<ref.*?(/>|</ref>)", "", m.group(1), flags=re.S)
    v = re.sub(r"\{\{Ruby\|([^|}]*)\|[^}]*\}\}", r"\1", v)
    v = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", v)
    v = re.sub(r"\{\{[^{}]*\}\}|'''?|\([^)]*''[^)]*\)", "", v).lstrip("* \n")
    return re.split(r"\n|<br\s*/?>|\(''", v)[0].strip()


def who(link):
    t = names["redir"].get(link, link); t = names["redir"].get(t, t)
    p = names["pages"].get(t)
    if not p: return {}
    es = p[1][0] if p[1] else ""
    return {"jp": field(p[0], "name_jp"), "eu": field(p[0], "name_dub"), "es": re.sub(r"\s*\([^)]*\)$", "", es)}


cards, order = {}, []
def split_file(f):
    m = re.match(r"^(.*?)-(\d+)([A-Z]?)( ?\(.*?\))?\.(?:png|jpg)$", f)
    return m and (m.group(1), m.group(2), m.group(3), (m.group(4) or "").strip(" ()"))


def add(f, name_cell, x):
    s = split_file(f)
    if not s or f not in usage or "img" not in usage[f]: return
    code, num, side, var = s
    cid = f"{code}-{num}" + (f"-{re.sub(r'[^a-z0-9]+', '-', var.lower())}" if var else "")
    lk = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", name_cell or "")
    link = lk.group(1).strip() if lk else None
    label = (lk.group(2) or lk.group(1)).strip() if lk else re.sub(r"[\[\]{}']", "", name_cell or "").strip()
    c = cards.get(cid)
    if not c:
        c = cards[cid] = {"id": cid, "set": code, "num": num, "names": [], "img": [], "type": "", "pos": "", "attr": "", "team": "", "rar": "", "var": var}
        order.append(cid)
    img = usage[f]["img"]
    if img[0] not in [i[0] for i in c["img"]]: c["img"].append(img[:3])
    if label and not any(n["en"] == label for n in c["names"]):
        n = dict(en=label, **who(link or label)); c["names"].append(n)
    if x:
        ty = re.sub(r"\s+", " ", re.sub(r"<br\s*/?>|\[\[File[^\]]*\]\]", " ", x.get("Type", "")))
        for k, v in TYPES.items():
            if k in ty.lower(): c["type"] = c["type"] or v; break
        c["pos"] = c["pos"] or "/".join(re.findall(r"\b(GK|DF|MF|FW)\b", ty)) or ("GK" if "Goalkeeper" in ty else "")
        c["attr"] = c["attr"] or "".join(ATTR.get(a, "") for a in re.findall(r"\{\{(\w+)\}\}", x.get("Attribute", x.get("Element", ""))))
        tm = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", x.get("Team", ""))
        c["team"] = c["team"] or ((tm.group(2) or tm.group(1)) if tm else "")
        r = re.search(r"\{\{Rarity\|([^}|]*)", x.get("Rarity", ""))
        c["rar"] = c["rar"] or (r.group(1) if r else "")


for src in (pages, {k: v for k, v in sandbox.items() if "Eiryhun" in k}):
    for t, w in src.items():
        for x in rows(w):
            f = re.search(r"\[\[File:([^|\]]+)", x.get("Card", ""))
            if f: add(f.group(1).strip().replace("_", " "), x.get("Card name", ""), x)
# Eleven Playca y restos: el nombre sale de la pagina del personaje o tecnica que usa la imagen
for f, v in sorted(usage.items()):
    s = split_file(f)
    if not s: continue
    use = [re.sub(r"/TCG$", "", t[8:]) if t.startswith("Gallery:") else t for t in v.get("use", []) if t.startswith("Gallery:") or ":" not in t]
    use = [t for t in use if t in names["pages"] and re.search(r"\{\{(Character|Hissatsu|Keshin|Soul|Item|Tactic)", names["pages"][t][0])]
    cid = f"{s[0]}-{s[1]}" + (f"-{re.sub(r'[^a-z0-9]+', '-', s[3].lower())}" if s[3] else "")
    if cid in cards and (cards[cid]["names"] and (not s[2] or len(cards[cid]["img"]) > 1)): continue
    use.sort(key=lambda t: "{{Character" in names["pages"][t][0])
    add(f, f"[[{use[0]}]]" if use else "", None)

# hereda ficha de la misma ilustracion base cuando una variante no la trae
for c in cards.values():
    base = cards.get(f"{c['set']}-{c['num']}")
    if c["var"] and base and base is not c:
        for k in ("names", "type", "pos", "attr", "team"): c[k] = c[k] or base[k]
        c["rar"] = base["rar"]
    if not c["type"] and c["names"]:
        n = names["redir"].get(c["names"][0]["en"], c["names"][0]["en"]); p = names["pages"].get(n, [""])[0]
        c["type"] = "Supertécnica" if "{{Hissatsu" in p else "Espíritu guerrero" if "{{Keshin" in p else "Jugador" if "{{Character" in p else ""

out = [cards[i] for i in sorted(cards, key=lambda i: (cards[i]["set"], int(cards[i]["num"]), cards[i]["var"]))]
(D / "catalog_raw.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf8")
C = collections.Counter
print("cartas", len(out), "| sin nombre", sum(not c["names"] for c in out), "| sin rareza", sum(not c["rar"] for c in out), "| 2 caras", sum(len(c["img"]) > 1 for c in out))
print("con ES", sum(any(n.get("es") for n in c["names"]) for c in out), "JP", sum(any(n.get("jp") for n in c["names"]) for c in out))
print(C(c["rar"] for c in out)); print(C(c["type"] for c in out)); print(C(c["set"] for c in out)); print(C(c["var"] for c in out).most_common(12))
print("sin nombre:", [c["id"] for c in out if not c["names"]][:30])
for i in ("1-1-001", "3-1-01", "FF-008", "R2-057", "IG-15-043", "EP-01-017", "P2-15", "1-1-020"): print(cards.get(i))
