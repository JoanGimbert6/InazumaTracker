"""Recoge anuncios de cartas sueltas de Mercari Japon (a la venta y vendidos).

Uso:  python collect_mercari.py [--only IG-15,3-6] [--pages 3] [--fresh]
Cada pasada actualiza los anuncios ya vistos y anota el dia en que uno pasa a vendido.
Solo lee paginas de busqueda publicas, con un Chrome normal, pocas pestanas y pausas.
"""
import argparse, asyncio, datetime as dt, json, pathlib, random, time, urllib.parse
from playwright.async_api import async_playwright

BASE = "https://jp.mercari.com/search?"
IE = ["1-1", "1-2", "2-1", "2-2", "2-3", "2-4"] + [f"3-{i}" for i in range(1, 7)]
SETS = (IE + ["R1", "R2", "FFI-1", "FFI-2", "TE", "P2"] + [f"Y{i}" for i in range(1, 10)]
        + [f"IG-{i:02}" for i in range(18)] + [f"IGS-{i:02}" for i in range(1, 13)])
GENERIC = ["【中古】イナズマイレブンTCG SR", "【中古】イナズマイレブンTCG LR", "【中古】イナズマイレブンTCG IR",
           "【中古】イナズマイレブンTCG DR", "【中古】イナズマイレブンTCG PR", "イナズマイレブンTCG イナズマレア",
           "イナズマイレブンGO TCG イナズマレア", "イナズマイレブンTCG プロモ", "イナズマイレブン イレブンプレカ SR"]
GRAB = """async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms));const g=new Map();
const grab=()=>document.querySelectorAll('li[data-testid="item-cell"]').forEach(li=>{
 const a=li.querySelector('a[href]'),n=li.querySelector('[data-testid="thumbnail-item-name"]'),
 p=li.querySelector('[data-testid="item-tile-price"]'),i=li.querySelector('img');
 if(a&&n&&p)g.set(a.getAttribute('href'),{price:p.innerText.replace(/\\s/g,''),ts:(i&&i.src.match(/\\?(\\d+)/)||[])[1]||null,title:n.innerText,sold:!!li.querySelector('[data-testid="item-tile-sticker"]')})});
for(let y=0;y<=document.body.scrollHeight&&y<22000;y+=600){window.scrollTo(0,y);await s(80);grab()}
return [...g].map(([k,v])=>({url:k,...v}))}"""


async def main(a):
    only = a.only.split(",") if a.only else None
    qs = [f"イナズマイレブンTCG {s}" for s in SETS if not only or s in only] + ([] if only else GENERIC)
    jobs = asyncio.Queue()
    for q in qs:
        for st in ("sold_out|trading", "on_sale"):
            jobs.put_nowait((q, st, 0))
    seen, now, t0 = {}, set(), time.time()
    today = dt.date.today().isoformat()
    out = pathlib.Path(a.out)
    old = {}
    if out.exists() and not a.fresh:
        old = {r["url"]: r for r in map(json.loads, out.read_text(encoding="utf8").splitlines())}
        seen.update(old)
    done_f = out.with_suffix(".done.json")
    done = set()  # si se corta, el mismo dia sigue donde iba; otro dia lo repasa todo
    if done_f.exists() and not a.fresh:
        d = json.loads(done_f.read_text(encoding="utf8"))
        done = set(d["keys"]) if isinstance(d, dict) and d["date"] == today else set()

    def save():
        tmp = out.with_suffix(".tmp")
        tmp.write_text("".join(json.dumps(v, ensure_ascii=False) + "\n" for v in seen.values()), encoding="utf8")
        tmp.replace(out)
        done_f.write_text(json.dumps({"date": today, "keys": sorted(done)}, ensure_ascii=False), encoding="utf8")

    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome", headless=True)
        ctx = await b.new_context(locale="ja-JP", viewport={"width": 1300, "height": 1400})

        async def worker():
            pg = await ctx.new_page()
            while not jobs.empty():
                q, st, page = jobs.get_nowait()
                key = f"{q}|{st}|{page}"
                if key in done or time.time() - t0 > a.max_seconds:
                    continue
                par = {"keyword": q, "status": st}
                if page:
                    par["page_token"] = f"v1:{page}"
                try:
                    await pg.goto(BASE + urllib.parse.urlencode(par), wait_until="domcontentloaded", timeout=25000)
                    await pg.wait_for_selector('[data-testid="thumbnail-item-name"]', timeout=18000)
                    rows = await pg.evaluate(GRAB)
                except Exception as e:
                    print("sin datos:", q, st, page, type(e).__name__, flush=True)
                    continue
                done.add(key)
                new = 0
                for r in rows:
                    k = r["url"]
                    if k in now:
                        continue
                    now.add(k); new += 1
                    was = seen.get(k, {})
                    r = dict(r, source="mercari", query=q, seen=today)
                    sold_on = was.get("sold_on") or (today if was and r["sold"] and not was["sold"] else None)
                    seen[k] = dict(r, sold_on=sold_on) if sold_on else r
                more = await pg.query_selector('[data-testid="pagination-next-button"]')
                if more and new > 25 and page + 1 < a.pages:
                    jobs.put_nowait((q, st, page + 1))
                save()
                print(f"{time.time()-t0:5.0f}s {q[-14:]} {st[:7]} p{page} +{new}/{len(rows)}", flush=True)
                await asyncio.sleep(random.uniform(.4, 1.0))
            await pg.close()

        await asyncio.gather(*[worker() for _ in range(a.tabs)])
        await b.close()
    save()
    print("total", len(seen), "en", round(time.time() - t0), "s ->", out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(pathlib.Path(__file__).parent.parent / "data" / "raw_mercari.jsonl"))
    ap.add_argument("--only"); ap.add_argument("--pages", type=int, default=3); ap.add_argument("--tabs", type=int, default=3)
    ap.add_argument("--fresh", action="store_true"); ap.add_argument("--max-seconds", type=int, default=100000)
    asyncio.run(main(ap.parse_args()))
