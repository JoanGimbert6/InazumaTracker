"""Conector opcional para la API oficial de eBay (Browse API, anuncios abiertos).

- Apagado si faltan EBAY_CLIENT_ID o EBAY_CLIENT_SECRET en .env o variables de entorno.
- Solo consulta anuncios abiertos mediante la API oficial (OAuth2 client credentials + /buy/browse/v1/item_summary/search).
- Guarda lecturas en formato FORMATO.md (data/lecturas/ebay_api.json) con escritura atomica.
- Solo usa la libreria estandar.
"""
import argparse, base64, datetime as dt, json, os, pathlib, sys, urllib.parse, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import build_prices as bp

ROOT = pathlib.Path(__file__).parent.parent
DEFAULT_DATA = ROOT / "data"
DEFAULT_OUT = DEFAULT_DATA / "lecturas" / "ebay_api.json"
DEFAULT_QUERIES = [
    "Inazuma Eleven TCG",
    "Inazuma Eleven GO TCG",
    "Inazuma Eleven Eleven Playca",
]
SCOPE = "https://api.ebay.com/oauth/api_scope"


def load_dotenv(env_path: pathlib.Path) -> dict:
    out = {}
    if not env_path.exists():
        return out
    for line in env_path.read_text(encoding="utf8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, _, v = s.partition("=")
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        if k:
            out[k] = v
    return out


def get_credentials(root_dir: pathlib.Path = ROOT, env: dict | None = None):
    src = env if env is not None else os.environ
    file_env = load_dotenv(root_dir / ".env")
    client_id = (src.get("EBAY_CLIENT_ID") or file_env.get("EBAY_CLIENT_ID") or "").strip()
    client_secret = (src.get("EBAY_CLIENT_SECRET") or file_env.get("EBAY_CLIENT_SECRET") or "").strip()
    marketplace = (src.get("EBAY_MARKETPLACE_ID") or file_env.get("EBAY_MARKETPLACE_ID") or "EBAY_ES").strip()
    sandbox = (src.get("EBAY_SANDBOX") or file_env.get("EBAY_SANDBOX") or "0").strip() == "1"
    if not client_id or not client_secret:
        return None
    return {"client_id": client_id, "client_secret": client_secret, "marketplace": marketplace, "sandbox": sandbox}


def _http_json(url: str, *, method="GET", headers=None, data=None, timeout=15):
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf8"))


def fetch_token(creds: dict, http_fn=_http_json) -> str:
    host = "https://api.sandbox.ebay.com" if creds["sandbox"] else "https://api.ebay.com"
    basic = base64.b64encode(f"{creds['client_id']}:{creds['client_secret']}".encode("utf8")).decode("ascii")
    body = urllib.parse.urlencode({"grant_type": "client_credentials", "scope": SCOPE}).encode("utf8")
    resp = http_fn(
        f"{host}/identity/v1/oauth2/token",
        method="POST",
        headers={
            "Authorization": f"Basic {basic}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        data=body,
    )
    token = resp.get("access_token")
    if not token:
        raise RuntimeError("Respuesta OAuth de eBay sin access_token")
    return token


def search_browse(token: str, query: str, *, marketplace="EBAY_ES", sandbox=False, limit=50, http_fn=_http_json) -> list:
    host = "https://api.sandbox.ebay.com" if sandbox else "https://api.ebay.com"
    qs = urllib.parse.urlencode({"q": query, "limit": str(min(max(1, limit), 200))})
    resp = http_fn(
        f"{host}/buy/browse/v1/item_summary/search?{qs}",
        method="GET",
        headers={
            "Authorization": f"Bearer {token}",
            "X-EBAY-C-MARKETPLACE-ID": marketplace,
        },
    )
    return resp.get("itemSummaries") or []


def parse_item_summary(item: dict, by_key: dict, sets: dict, seen_date: str):
    title = (item.get("title") or "").strip()
    url = (item.get("itemWebUrl") or "").strip()
    price_obj = item.get("price") or {}
    val_raw = price_obj.get("value")
    cur = (price_obj.get("currency") or "").upper()
    if not title or not url or val_raw is None or cur not in ("EUR", "USD", "GBP", "JPY"):
        return None

    found, t = bp.find_cards(title, by_key)
    if not found or bp.TWO_CARD.search(t) or len(found) > 1:
        return None
    s_code, num = found.pop()
    if bp.denom_mismatch(t, s_code, num, sets):
        return None
    if bp.LOT.search(t) or bp.VARIANT.search(t):
        return None
    c = by_key[(s_code, num)]
    if c["set"][:1] == "P" or c["set"][:4] in ("IG-P", "IG-A"):
        parts = [bp.norm(w) for x in c["jp"].split(" / ") for w in x.split() if len(bp.norm(w)) > 1]
        name_parts = [bp.norm(w) for w in c["name"].split() if len(bp.norm(w)) > 2]
        if not any(w in bp.norm(t) for w in parts + name_parts):
            return None

    opts = set(item.get("buyingOptions") or [])
    is_fixed = "FIXED_PRICE" in opts
    tipo = "oferta" if is_fixed else "subasta"
    price_val = int(round(float(val_raw))) if cur == "JPY" else round(float(val_raw), 2)
    cond = (item.get("condition") or "").strip()
    ship = None
    ship_opts = item.get("shippingOptions") or []
    if ship_opts and isinstance(ship_opts[0].get("shippingCost"), dict):
        try:
            ship = round(float(ship_opts[0]["shippingCost"]["value"]), 2)
        except Exception:
            ship = None

    ed = bp.normalize_edicion(None, "", title) or ("?" if sets[c["set"]]["eu"] else "japonesa")
    entry = {
        "w": "ebay",
        "url": url,
        "titulo": title,
        "precio": price_val,
        "moneda": cur,
        "por": "carta",
        "n": 1,
        "cartas": c["id"],
        "tipo": tipo,
        "vendida": None,
        "visto": seen_date,
        "edicion": ed,
        "estado": cond,
        "envio": ship,
        "seguridad": "media",
        "prueba": "codigo en titulo (eBay Browse API)",
        "nota": "",
        "espejo_de": None,
    }
    if cur == "EUR":
        entry["eur"] = price_val
    elif cur == "JPY":
        entry["jpy"] = price_val
    return entry


def sync_ebay_browse(
    *,
    root_dir: pathlib.Path = ROOT,
    data_dir: pathlib.Path = DEFAULT_DATA,
    out_path: pathlib.Path | None = None,
    queries: list | None = None,
    limit: int = 50,
    today: dt.date | None = None,
    env: dict | None = None,
    http_fn=_http_json,
):
    creds = get_credentials(root_dir=root_dir, env=env)
    if creds is None:
        return {"enabled": False, "count": 0, "reason": "sin claves EBAY_CLIENT_ID / EBAY_CLIENT_SECRET"}

    D = pathlib.Path(data_dir)
    cards = json.loads((D / "app" / "cards.json").read_text(encoding="utf8"))
    sets = {s["code"]: s for s in json.loads((D / "app" / "sets.json").read_text(encoding="utf8"))}
    by_key = {(c["set"], int(c["num"])): c for c in cards if not c["var"]}
    seen_date = (today or dt.date.today()).isoformat()

    token = fetch_token(creds, http_fn=http_fn)
    entries = []
    seen_urls = set()
    for q in queries or DEFAULT_QUERIES:
        items = search_browse(
            token, q, marketplace=creds["marketplace"], sandbox=creds["sandbox"], limit=limit, http_fn=http_fn
        )
        for item in items:
            parsed = parse_item_summary(item, by_key, sets, seen_date)
            if not parsed:
                continue
            u = bp.norm_url(parsed["url"])
            if u in seen_urls:
                continue
            seen_urls.add(u)
            entries.append(parsed)

    target = pathlib.Path(out_path) if out_path else (D / "lecturas" / "ebay_api.json")
    bp.atomic_write(target, json.dumps(entries, ensure_ascii=False, indent=1) + "\n")
    return {"enabled": True, "count": len(entries), "out": str(target)}


def main():
    ap = argparse.ArgumentParser(description="Conector opcional eBay Browse API (anuncios abiertos)")
    ap.add_argument("--data-dir", default=str(DEFAULT_DATA))
    ap.add_argument("--out", default=None)
    ap.add_argument("--limit", type=int, default=50)
    args = ap.parse_args()
    res = sync_ebay_browse(data_dir=pathlib.Path(args.data_dir), out_path=args.out, limit=args.limit)
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
