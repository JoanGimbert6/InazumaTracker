"""Construye el catalogo de Inazuma Eleven License (serie "el") desde la API de la wiki.

Uso:
  python -X utf8 pipeline/build_eleven_license.py           # usa data/wiki/eleven_license.json
  python -X utf8 pipeline/build_eleven_license.py --fetch   # actualiza desde la API MediaWiki con pausas
"""
import argparse, json, pathlib, re, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).parent.parent
WIKI_PATH = ROOT / "data" / "wiki" / "eleven_license.json"
API = "https://inazuma-eleven.fandom.com/api.php?"
UA = "InazumaTracker-catalog/0.1 (https://github.com/inazumatracker; MediaWiki API)"

# Expansiones confirmadas por la categoria Category:Eleven License images, CoroCoro Online y tiendas
# codigo: (nombre ES, tipo, titulo JP, fecha ISO o None, incompleta)
SETS = {
    "EL01": ("Eleven License Vol. 1", "sobre", "イレブンライセンス Vol.1", "2018-05-26", False),
    "EL02": ("Eleven License Vol. 2", "sobre", "イレブンライセンス Vol.2", "2018-07-14", False),
    "EL03": ("Eleven License Vol. 3", "sobre", "イレブンライセンス Vol.3", "2018-09-15", False),
    "EL04": ("Eleven License Vol. 4", "sobre", "イレブンライセンス Vol.4", "2018-11-17", False),
    "EL05": ("Eleven License Vol. 5", "sobre", "イレブンライセンス Vol.5", "2019-02-23", False),
    "EL06": ("Eleven License Vol. 6", "sobre", "イレブンライセンス Vol.6", "2019-05-25", False),
    "ELD": ("Eleven License: Geki Dash Selection", "sobre", "イレブンライセンス 激ダッシュセレクション", "2018-10-27", False),
    "ELG": ("Eleven License: Choujigen Geki 6 Set", "pack", "イレブンライセンス 超次元激6セット", "2019-04-27", False),
    "ELP": ("Eleven License, promos", "promo", "イレブンライセンス プロモ", None, True),
    "ELR": ("Eleven License con ramos de flores, 10 aniversario", "promo", "イナズマイレブン展 入場特典", "2019-05-17", False),
    "ELX": ("Eleven License, prototipos", "promo", "イナズマイレブン大復活祭 スペシャル・プロトタイプ", "2018-01-21", False),
}

# Regalos de entrada a eventos, sin chip ni código impreso: ELR, ELX y su número son nuestros. No están en la wiki y faltan sus imágenes.
# ELR: una de doce al azar en la exposición «Inazuma Eleven Ten» de Tokio y Osaka, mayo y junio de 2019. ELX: una de cuatro en el «Dai Fukkatsusai».
SIN_CODIGO = {
    "ELR": ["Inamori Asuto", "Haizaki Ryouhei", "Nosaka Yuuma", "Endou Mamoru", "Kazemaru Ichirouta", "Gouenji Shuuya", "Fubuki Shirou", "Fudou Akio", "Kidou Yuuto", "Kira Hiroto", "Kiyama Tatsuya", "Ichihoshi Hikaru"],
    "ELX": ["Endou Mamoru", "Inamori Asuto", "Haizaki Ryouhei", "Nosaka Yuuma"],
}

# Rarezas y posiciones confirmadas directamente en articulos oficiales de CoroCoro Online
# (corocoro-news.jp/news/35680/, /35688/, /52593/, /special/50008/, /46626/)
COROCORO_META = {
    "EL05-10": {"rar": "★4", "type": "Entrenador"},
    "EL05-11": {"rar": "★4", "type": "Entrenador"},
    "EL05-12": {"rar": "★4", "pos": "FW"},
    "EL05-13": {"rar": "★4", "pos": "MF"},
    "EL05-14": {"rar": "★4", "pos": "MF"},
    "EL06-06": {"rar": "★4", "pos": "MF"},
    "EL06-07": {"rar": "★4", "pos": "FW"},
    "EL06-08": {"rar": "★4", "pos": "MF"},
    "EL06-09": {"rar": "★4", "pos": "DF"},
    "EL06-10": {"rar": "★4", "pos": "FW"},
    "EL06-11": {"rar": "★4", "pos": "MF"},
    "EL06-12": {"rar": "★4", "pos": "MF"},
    "EL06-13": {"rar": "★4", "pos": "MF"},
    "EL06-14": {"rar": "★4", "pos": "FW"},
    "EL06-15": {"rar": "★4", "pos": "GK"},
    "EL06-16": {"rar": "★4", "pos": "DF"},
    "EL06-20": {"rar": "★5", "pos": "FW"},
    "EL06-21": {"rar": "★6"},
}

# En Ares, Xavier Foster se llama Tatsuya; la wiki lo guarda en otra pagina
TATSUYA = {"name": "Xavier Foster", "romaji": "Kiyama Tatsuya", "jp": "基山 タツヤ", "eu": ""}

RAREZAS = json.loads((ROOT / "data" / "licencias.json").read_text(encoding="utf8"))["rarezas"]

IMG_RE = re.compile(r"images/([0-9a-f]/[0-9a-f]{2}/.+?)/revision/latest\?cb=(\d+)")
FILE_RE = re.compile(r"^(EL(?:0[1-6]|[DGP]))-(\d{2})(?: \(([^)]+)\))?\.(?:png|jpg)$")


def _field(w, k):
    m = re.search(r"\n\s*\|\s*" + k + r"\s*=\s*(.*?)(?=\n\s*\||\n?\}\})", w, re.S)
    if not m:
        return ""
    v = re.sub(r"<ref.*?(/>|</ref>)", "", m.group(1), flags=re.S)
    v = re.sub(r"\{\{Ruby\|([^|}]*)\|[^}]*\}\}", r"\1", v)
    v = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", v)
    v = re.sub(r"\{\{[^{}]*\}\}|'''?|\([^)]*''[^)]*\)", "", v).lstrip("* \n")
    return re.split(r"\n|<br\s*/?>|\(''", v)[0].strip()


def _q(**k):
    time.sleep(1)
    url = API + urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": "2", **k})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    return json.load(urllib.request.urlopen(req, timeout=30))


def _all(**k):
    cont = {}
    while True:
        r = _q(**k, **cont)
        yield r
        if "continue" not in r:
            return
        cont = r["continue"]


def fetch_wiki(out_path=WIKI_PATH):
    """Consulta la API de la wiki (Category:Eleven License images) y guarda un volcado compacto."""
    cat = []
    for r in _all(list="categorymembers", cmtitle="Category:Eleven License images", cmlimit=500):
        cat += [x["title"] for x in r["query"]["categorymembers"]]

    files = {}
    for i in range(0, len(cat), 50):
        for r in _all(titles="|".join(cat[i:i + 50]), prop="fileusage|imageinfo", fulimit=500, iiprop="url|size|sha1|timestamp"):
            for p in r["query"]["pages"]:
                o = files.setdefault(p["title"], {"use": [], "info": None})
                o["use"] += [x["title"] for x in p.get("fileusage", []) if not x["title"].startswith(("User", "Board"))]
                if p.get("imageinfo"):
                    x = p["imageinfo"][0]
                    o["info"] = {"url": x["url"], "w": x["width"], "h": x["height"], "sha1": x.get("sha1", ""), "ts": x.get("timestamp", "")}

    targets = sorted({
        re.sub(r"/TCG$", "", t[8:]) if t.startswith("Gallery:") else t
        for o in files.values() for t in o["use"]
    })
    pages, redir, es_links = {}, {}, {}
    for i in range(0, len(targets), 20):
        r = _q(titles="|".join(targets[i:i + 20]), prop="revisions|langlinks", rvprop="content", rvslots="main", lllang="es", lllimit=500, redirects=1)["query"]
        for x in r.get("redirects", []) + r.get("normalized", []):
            redir[x["from"]] = x["to"]
        for p in r["pages"]:
            t = p["title"]
            if p.get("revisions"):
                w = p["revisions"][0]["slots"]["main"].get("content", "")
                kind = "Hissatsu" if "{{Hissatsu" in w else "Character" if "{{Character" in w else "Other"
                pages[t] = {
                    "kind": kind,
                    "jp": _field(w, "name_jp"),
                    "dub": _field(w, "name_dub"),
                    "pos": _field(w, "position"),
                }
            if p.get("langlinks"):
                es_links[t] = p["langlinks"][0]["title"]

    snap = {"category": "Category:Eleven License images", "files": files, "pages": pages, "redir": redir, "es": es_links}
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(snap, ensure_ascii=False, indent=1) + "\n", encoding="utf8")
    return snap


def build_snapshot_from_temp(temp_dir, out_path=WIKI_PATH):
    """Construye data/wiki/eleven_license.json a partir de los volcados ya bajados en temp_dir."""
    D = pathlib.Path(temp_dir)
    cat = json.loads((D / "files.json").read_text(encoding="utf8"))["cat"]
    uso = json.loads((D / "uso.json").read_text(encoding="utf8"))["uso"]
    pag = json.loads((D / "paginas.json").read_text(encoding="utf8"))
    ll_es = json.loads((D / "langlinks_es.json").read_text(encoding="utf8"))

    files = {}
    for title in sorted(cat):
        u = uso.get(title, {})
        info = pag["info"].get(title, {})
        files[title] = {
            "use": [t for t in u.get("use", []) if not t.startswith(("User", "Board"))],
            "info": {"url": info["url"], "w": info["width"], "h": info["height"], "sha1": info.get("sha1", ""), "ts": info.get("timestamp", "")},
        }

    targets = sorted({
        pag["redir"].get(re.sub(r"/TCG$", "", t[8:]) if t.startswith("Gallery:") else t,
                         re.sub(r"/TCG$", "", t[8:]) if t.startswith("Gallery:") else t)
        for o in files.values() for t in o["use"]
    })
    pages = {}
    for t in targets:
        w = pag["pages"].get(t, "")
        if not w:
            continue
        kind = "Hissatsu" if "{{Hissatsu" in w else "Character" if "{{Character" in w else "Other"
        pages[t] = {"kind": kind, "jp": _field(w, "name_jp"), "dub": _field(w, "name_dub"), "pos": _field(w, "position")}

    snap = {
        "category": "Category:Eleven License images",
        "files": files,
        "pages": pages,
        "redir": {k: v for k, v in pag["redir"].items() if v in pages},
        "es": {k: v for k, v in ll_es.items() if k in pages},
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(snap, ensure_ascii=False, indent=1) + "\n", encoding="utf8")
    return snap


def _clean_name(s):
    if not s or "{{" in s:
        return ""
    s = re.sub(r"<[^>]+>|\[\[|\]\]", "", s).strip()
    return re.sub(r"\s*\((?:anime|games?|manga)[^)]*\)", "", s).strip()


def build_el_data(existing_cards, wiki_path=WIKI_PATH, names_path=ROOT / "data" / "wiki" / "names.json"):
    """Devuelve (el_sets, el_cards, resumen) enlazando personajes con existing_cards."""
    snap = json.loads(pathlib.Path(wiki_path).read_text(encoding="utf8"))
    names_wiki = json.loads(pathlib.Path(names_path).read_text(encoding="utf8")) if pathlib.Path(names_path).exists() else {"pages": {}, "redir": {}}

    # Mapa de personajes ya existentes en el catalogo para conservar exactamente name/romaji/jp/eu
    canon = {}
    for c in existing_cards:
        if c["type"] not in ("Jugador", "Titular", "Reserva", "Portero"):
            continue
        ns = c["name"].split(" / ")
        rs = (c["romaji"] or c["name"]).split(" / ")
        js = c["jp"].split(" / ") if c["jp"] else [""] * len(ns)
        eus = c["eu"].split(" / ") if c["eu"] else [""] * len(ns)
        if len(ns) == len(rs):
            for n, r, j, e in zip(ns, rs, js + [""] * len(ns), eus + [""] * len(ns)):
                if r not in canon:
                    canon[r] = {"name": n, "romaji": r, "jp": j, "eu": e}
                elif not canon[r]["jp"] and j:
                    canon[r]["jp"] = j

    def resolve_person(en):
        if en in canon:
            return canon[en]
        p = snap["pages"].get(en, {})
        es = _clean_name(re.sub(r"\s*\([^)]*\)$", "", snap["es"].get(en, "")))
        if not es:
            nw_t = names_wiki["redir"].get(en, en)
            nw = names_wiki["pages"].get(nw_t)
            if nw and nw[1]:
                es = _clean_name(re.sub(r"\s*\([^)]*\)$", "", nw[1][0]))
        dub = _clean_name(p.get("dub", ""))
        jp = _clean_name(p.get("jp", ""))
        name = es or dub or en
        return {"name": name, "romaji": en, "jp": jp, "eu": dub if dub not in (name, en) else ""}

    cards = []
    canceled = []
    by_set = {k: [] for k in SETS}

    for title in sorted(snap["files"]):
        fname = title.removeprefix("File:")
        m = FILE_RE.match(fname)
        if not m:
            continue
        set_code, num, var = m.group(1), m.group(2), m.group(3) or ""
        if var.lower().startswith("cancel"):
            canceled.append(fname)
            continue
        entry = snap["files"][title]
        info = entry["info"]
        im_m = IMG_RE.search(info["url"])
        if not im_m:
            raise ValueError(f"URL de imagen no reconocida: {title} -> {info['url']}")
        img = [[im_m.group(1), int(im_m.group(2)), info["w"], info["h"]]]

        # Separa personajes y tecnicas de las paginas que usan la imagen
        chars = []
        for u in entry["use"]:
            t = re.sub(r"/TCG$", "", u[8:]) if u.startswith("Gallery:") else u
            t = snap["redir"].get(t, t)
            if t not in chars and snap["pages"].get(t, {}).get("kind") == "Character":
                chars.append(t)

        # Orden canonico en cartas dobles (consistente con el codigo/corocoro)
        cid = f"{set_code}-{num}" + (f"-{re.sub(r'[^a-z0-9]+', '-', var.lower())}" if var else "")
        people = [resolve_person(ch) for ch in chars]
        if people:
            name = " / ".join(p["name"] for p in people)
            rom_list = [p["romaji"] for p in people]
            romaji = " / ".join(rom_list)
            if romaji == name:
                romaji = ""
            jp = " / ".join(p["jp"] for p in people) if all(p["jp"] for p in people) else ""
            eu = " / ".join(p["eu"] for p in people) if any(p["eu"] for p in people) and all(p["eu"] or p["name"] for p in people) else ""
            if eu in (name, romaji):
                eu = ""
            card_type = "Jugador"
        else:
            name, romaji, jp, eu, card_type = f"Licencia {set_code} {num}", "", "", "", ""

        meta = COROCORO_META.get(cid, {})
        pos = meta.get("pos", "")
        rar = RAREZAS.get(cid) or meta.get("rar", "")
        if meta.get("type"):
            card_type = meta["type"]

        c = {
            "id": cid, "set": set_code, "num": num,
            "name": name, "romaji": romaji, "jp": jp, "eu": eu,
            "type": card_type, "pos": pos, "attr": "", "team": "",
            "rar": rar, "var": var, "img": img,
        }
        cards.append(c)
        by_set[set_code].append(c)

    for code, gente in SIN_CODIGO.items():
        for i, quien in enumerate(gente, 1):
            c = {"id": f"{code}-{i:02}", "set": code, "num": f"{i:02}", **(TATSUYA if quien == "Kiyama Tatsuya" else resolve_person(quien)), "type": "Jugador", "pos": "", "attr": "", "team": "", "rar": "", "var": "", "img": []}
            cards.append(c)
            by_set[code].append(c)

    cards.sort(key=lambda c: (list(SETS).index(c["set"]), int(c["num"]), c["var"]))
    el_sets = []
    for code, (name, kind, jp, date, inc) in SETS.items():
        n = len({int(c["num"]) for c in by_set[code]})
        s = {"code": code, "serie": "el", "name": name, "kind": kind, "prod": code, "jp": jp, "date": date, "n": n, "eu": False}
        if inc:
            s["incompleta"] = True
        el_sets.append(s)

    return el_sets, cards, {"canceled": canceled, "total": len(cards), "base": sum(not c["var"] for c in cards), "vars": sum(bool(c["var"]) for c in cards)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true", help="Actualiza data/wiki/eleven_license.json desde la API de Fandom")
    ap.add_argument("--from-temp", default=None, help="Convierte volcados temporales a data/wiki/eleven_license.json")
    args = ap.parse_args()
    if args.fetch:
        fetch_wiki()
    elif args.from_temp:
        build_snapshot_from_temp(args.from_temp)
    existing = json.loads((ROOT / "data" / "app" / "cards.json").read_text(encoding="utf8"))
    existing = [c for c in existing if not c["set"].startswith("EL")]
    sets, cards, info = build_el_data(existing)
    print(info)
    for s in sets:
        print(f"  {s['code']:5} n={s['n']:2} date={str(s['date']):10} inc={s.get('incompleta', False)}  {s['name']}")
    bad = [c["id"] for c in cards if re.search(r"[{}\[\]<>]|PAGENAME", c["name"] + c["jp"] + c["eu"] + c["romaji"])]
    print("nombres raros:", bad)
    print("sin nombre real:", [c["id"] for c in cards if c["name"].startswith("Licencia ")])
    print("con rareza confirmada:", sum(bool(c["rar"]) for c in cards))
