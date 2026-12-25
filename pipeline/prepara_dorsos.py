"""Prepara los dorsos de las cartas a partir de fotos.

    python -X utf8 pipeline/prepara_dorsos.py [--raiz RUTA_DEL_PROYECTO] [--privado DIR] [--lamina ARCHIVO.png]

Entrada:  data/dorsos_manual.json (en git) y las fotos que nombra, en data/privado (fuera de git)
Salida:   data/escaneos/dorsos/dorso-<tipo>-0-<ancho>.webp (fuera de git) y data/app/dorsos.json (en git)
Con cada foto: endereza la perspectiva, iguala la luz, pone negro y blanco en su sitio, limpia el borde gastado
y, si hace falta, tapa un reflejo con el mismo trozo de otra foto del mismo dorso. No dibuja nada.
Necesita Pillow y numpy.
"""
import argparse, hashlib, json, pathlib

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

AQUI = pathlib.Path(__file__).parent.parent
ANCHOS = [160, 240, 320, 480, 640, 960]  # los mismos que en public/js/imagen.js
W, H = 756, 1056  # 63 x 88 mm
anchos = lambda w: [a for a in ANCHOS if a < w * 0.9] + [w]


def endereza(foto, esquinas, w=W, h=H):
    im = ImageOps.exif_transpose(Image.open(foto)).convert("RGB")
    A, b = [], []
    for (x, y), (u, v) in zip([(0, 0), (w, 0), (w, h), (0, h)], esquinas):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        b += [u, v]
    k = np.linalg.solve(np.array(A, float), np.array(b, float))
    return np.asarray(im.transform((w, h), Image.PERSPECTIVE, tuple(k), Image.BICUBIC), np.float32)


def iguala_luz(a, tintas=12, vueltas=14):
    """Una tinta impresa es del mismo color en toda la carta. Agrupa los colores y busca la luz (una superficie suave por canal) que mejor los iguala."""
    p = np.log(np.asarray(Image.fromarray(a.clip(0, 255).astype("uint8")).resize((126, 176), Image.BOX), np.float32) + 6).reshape(-1, 3)
    y, x = [v.ravel() for v in np.mgrid[-1:1:176j, -1:1:126j]]
    B = lambda x, y: np.stack([x, y, x * x, x * y, y * y], -1)
    Bp = B(x, y); Bp = Bp - Bp.mean(0); luz = np.zeros_like(p)
    c = p[np.random.default_rng(4).choice(len(p), tintas, replace=False)]
    for _ in range(vueltas):
        q = p - luz
        for _ in range(4):
            g = ((q[:, None] - c[None]) ** 2).sum(2).argmin(1)
            c = np.stack([q[g == i].mean(0) if (g == i).any() else c[i] for i in range(tintas)])
        r = p - c[g]; d = np.linalg.norm(q - c[g], axis=1); w = 1 / (1 + (d / 0.12) ** 2)
        for i in range(tintas):  # la parte de la luz que comparten los puntos de una misma tinta
            m = g == i
            if m.any(): r[m] -= (r[m] * w[m, None]).sum(0) / w[m].sum()
        Bc = Bp.copy()
        for i in range(tintas):
            m = g == i
            if m.any(): Bc[m] -= (Bc[m] * w[m, None]).sum(0) / w[m].sum()
        k = np.linalg.solve((Bc * w[:, None]).T @ Bc + np.eye(5) * 2, (Bc * w[:, None]).T @ r); luz = Bp @ k
    yy, xx = np.mgrid[-1:1:complex(0, a.shape[0]), -1:1:complex(0, a.shape[1])]
    g = B(xx, yy) - B(x, y).mean(0)
    return (a + 6) / np.exp((g @ k).clip(-0.7, 0.7)) - 6


def niveles(a, t):
    """El blanco impreso, a blanco; el negro, a casi negro. Con `blanco` y `negro` se dice dónde están (fracciones de la carta)."""
    def lee(z): x0, y0, x1, y1 = z; return a[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].reshape(-1, 3)
    n = np.median(lee(t["negro"]), 0) if "negro" in t else np.percentile(a.reshape(-1, 3), 0.5, 0)
    z = lee(t["blanco"]); b = np.median(z[z.sum(1) >= np.percentile(z.sum(1), 80)], 0)
    q = ((a - n) / (b - n)).clip(0, None); gris = q.mean(2, keepdims=True)
    q = gris + (q - gris) * t.get("color", 1)
    return 14 + q.clip(0, 1.03) ** t.get("gamma", 1) * (t.get("tope", 246) - 14)


def borde(a, t):
    """El filo gastado, la funda y lo que se cuele de fondo: se cubre con el color que hay justo dentro."""
    m = max(2, round(t.get("borde", 0.02) * W)); y = np.arange(H).clip(m, H - 1 - m); x = np.arange(W).clip(m, W - 1 - m)
    if not t.get("liso"): return a[y][:, x]
    s = np.minimum(np.minimum(np.arange(H), H - 1 - np.arange(H))[:, None], np.minimum(np.arange(W), W - 1 - np.arange(W))[None])
    f = ((s - m) / 3).clip(0, 1)[..., None]; anillo = a[(s >= m * 0.6) & (s < m)]
    return a * f + np.array(t.get("filo", np.median(anillo, 0)), np.float32) * (1 - f)


def mascara(zonas, blando=8):
    m = Image.new("L", (W, H)); d = ImageDraw.Draw(m)
    for z in zonas: d.polygon([(x * W, y * H) for x, y in z], fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blando)), np.float32)[..., None] / 255


def suave(a, r=6):
    return np.stack([np.asarray(Image.fromarray(a[..., c].clip(0, 255).astype("uint8")).filter(ImageFilter.GaussianBlur(r)), np.float32) for c in range(3)], -1)


def color_de(a, r, salvo=()):
    """El detalle de esta foto con el color de otra mejor iluminada. Las dos están casadas punto a punto. `salvo`: donde el dibujo no es el mismo."""
    x, y = borde(a, {"borde": 0.03}), borde(r, {"borde": 0.03}); q = (suave(y) + 10) / (suave(x) + 10)
    if not len(salvo): return a * q
    m = mascara(salvo, 5); rojo = (((a[..., 0] - np.maximum(a[..., 1], a[..., 2])) / (a[..., 0] + 8) - 0.45) / 0.08).clip(0, 1)[..., None]
    media = np.median(q[(m < 0.05)[..., 0]], 0)  # ahí, el fondo rojo se corrige como en el resto, y las letras se quedan como están
    return a * (q * (1 - m) + m * (rojo * media + 1 - rojo))


def iguala_color(a, b, zona):
    """Ajusta media y contraste de `b` para que case con `a` en `zona` (sin tocar la propia zona parcheada)."""
    x0, y0, x1, y1 = zona
    ra = a[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].reshape(-1, 3)
    rb = b[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)].reshape(-1, 3)
    return (b - rb.mean(0)) * (ra.std(0) / (rb.std(0) + 1e-5)) + ra.mean(0)


def fondo_limpio(b):
    """Rellena los brillos de `b` con píxeles oscuros de la misma columna y misma fase de trama, sin inventar dibujo."""
    out = b.copy()
    brillo = (b.max(2) > 74) | ((b.max(2) - b.min(2)) > 26)
    for x in range(W):
        osc = np.where(~brillo[:, x])[0]
        osc = osc[(osc > 55) & (osc < H - 55)]
        if len(osc) <= 10: continue
        mal = np.where(brillo[:, x])[0]
        for y in mal[(mal > 40) & (mal < H - 40)]:
            misma = osc[(osc - y) % 6 == 0]
            ref = misma[np.abs(misma - y).argmin()] if len(misma) else osc[np.abs(osc - y).argmin()]
            out[y, x] = b[ref, x]
    return out


def hace(n, tipos, privado):
    t = tipos[n]; a = niveles(iguala_luz(endereza(privado / t["foto"], t["esquinas"])), t)
    if "color_de" in t:
        r = t["color_de"]; a = color_de(a, hace(r["tipo"], tipos, privado) if "tipo" in r else niveles(iguala_luz(endereza(privado / r["foto"], r["esquinas"])), {**t, **r}), r.get("salvo", ()))
    for p in t.get("parches", []):  # el mismo trozo, de otra foto del mismo dorso o de otro que lo comparte
        b = hace(p["tipo"], tipos, privado) if "tipo" in p else niveles(iguala_luz(endereza(privado / p["foto"], p["esquinas"])), {**t, **p})
        if "ajusta" in p: b = iguala_color(a, b, p["ajusta"])
        if "recorta_y" in p:
            lim = int(p["recorta_y"] * H)
            b = b.copy(); b[lim:] = b[lim - 1:lim]
        m = mascara(p["zonas"], p.get("blando", 8))
        if p.get("fondo_calido"):  # conserva las llamas cálidas saturadas y pone el rayado oscuro limpio de `b` detrás
            sat = a.max(2) - a.min(2)
            calido = ((a[..., 0] - a[..., 2] - 18) / 22).clip(0, 1)
            llama = ((sat - 24) / 30).clip(0, 1) * calido
            llama = np.asarray(Image.fromarray((llama * 255).astype("uint8")).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255.0
            bg = fondo_limpio(b)
            m_bg = np.maximum(m, (1 - llama)[..., None])
            a = a * (1 - m_bg) + (b * m + bg * (1 - m)) * m_bg
            continue
        if p.get("fondo"):  # además, todo lo que en las dos es fondo oscuro (en la primera, gris: así no pasan los reflejos)
            f = ((a.max(2) - a.min(2) - 25) / 40).clip(0, 1)[..., None]; a = a * f + 20 * (1 - f)
            v = np.maximum(a.max(2) - a.min(2), b.max(2)).clip(0, 255).astype("uint8"); v = np.asarray(Image.fromarray(v).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(4)), np.float32)[..., None]
            m = np.maximum(m, ((p["fondo"] - v) / 25).clip(0, 1))
        a = a * (1 - m) + b * m
    return borde(a, t)


def imagen(a, t):
    im = Image.fromarray(a.clip(0, 255).astype("uint8"))
    return im.filter(ImageFilter.UnsharpMask(1.6, t.get("nitidez", 60), 2))


def main():
    p = argparse.ArgumentParser(); p.add_argument("--raiz", type=pathlib.Path, default=AQUI); p.add_argument("--privado", type=pathlib.Path); p.add_argument("--salida", type=pathlib.Path); p.add_argument("--lamina")
    o = p.parse_args(); manual = json.loads((o.raiz / "data/dorsos_manual.json").read_text(encoding="utf8")); privado = o.privado or o.raiz / "data/privado"
    sale = o.salida or o.raiz / "data/escaneos/dorsos"; sale.mkdir(parents=True, exist_ok=True); indice, ims = {}, []
    for n, t in manual["tipos"].items():
        if t.get("solo_parche"): continue
        im = imagen(hace(n, manual["tipos"], privado), t); w = t.get("ancho", W); im = im if w == W else im.resize((w, round(w * H / W)), Image.LANCZOS)
        ver = hashlib.sha1(im.tobytes()).hexdigest()[:8]; indice[n] = [f"/img/carta/dorso-{n}-0", ver, im.width, im.height]; ims.append(im)
        for a in anchos(w): (im if a == w else im.resize((a, round(a * im.height / im.width)), Image.LANCZOS)).save(sale / f"dorso-{n}-0-{a}.webp", quality=88, method=6)
        print(n, im.size, ver)
    (o.raiz / "data/app/dorsos.json").write_text(json.dumps({"tipos": indice, **manual["reparto"]}, ensure_ascii=False, indent=1) + "\n", encoding="utf8")
    if o.lamina:
        s = Image.new("RGB", (sum(i.width + 12 for i in ims), H), "#777"); x = 0
        for i in ims: s.paste(i, (x, 0)); x += i.width + 12
        s.save(o.lamina)


if __name__ == "__main__":
    main()
