"""Lo mismo que hace public/js/lector.js, en Python: contraste, manchas, renglones y recorte.
Si cambia uno tiene que cambiar el otro; test/escaner.test.js y paridad.py comprueban que coinciden."""
import cv2, numpy as np

GRUESO, SUELO = .38, 6
ALTO, HR, ANCHO, MED = 20, 32, 256, 8   # letra de trabajo, alto y ancho del recorte, medio margen
# x0, x1 (a lo ancho), y0, y1 (desde abajo), alto de letra, borde esperado del código, altura esperada. Todo en anchos de carta.
ZONAS = {
    'clasica': dict(x=(.6, 1.02), y=(-.03, .15), h=.0145, der=[.912], yc=.05),
    'go': dict(x=(.45, .76), y=(-.02, .13), h=.0125, der=[.692], yc=.043),
    'goH': dict(x=(.855, 1.165), y=(-.02, .13), h=.0125, der=[1.097], yc=.043),
    'playca': dict(x=(0, .5), y=(-.02, .13), h=.0165, izq=[.25, .08], yc=.045),
    'clasicaH': dict(x=(.95, 1.43), y=(-.03, .13), h=.0145, der=[1.3], yc=.05),
    'playcaS': dict(x=(.95, 1.43), y=(-.03, .13), h=.0165, der=[1.3], yc=.045),
}

def contraste(im, h0, modo):
    """im RGB con letras de h0 píxeles -> tinta 0..1 con letras de ALTO píxeles.
    Se quita todo lo que sea más grueso que un trazo (fondos, bordes) y se iguala el contraste de cada sitio."""
    r, g, b = cv2.split(im); L = (255 - cv2.max(cv2.max(r, g), b) if modo else cv2.min(cv2.min(r, g), b)).astype(np.float32)
    k = 2 * max(2, round(h0 * GRUESO)) + 1; K = np.ones((k, k), np.uint8)
    t = L - cv2.morphologyEx(L, cv2.MORPH_OPEN, K, borderType=cv2.BORDER_REPLICATE)
    k = 2 * max(6, round(h0 * 1.35)) + 1; bf = lambda x: cv2.boxFilter(x, cv2.CV_32F, (k, k), normalize=False, borderType=cv2.BORDER_CONSTANT)
    q = np.sqrt(np.maximum(0, bf(t * t) / bf(np.ones_like(t)))); d = np.clip((t / (q + SUELO) - .35) / 1.7, 0, 1).astype(np.float32); e = ALTO / h0
    return np.clip(cv2.resize(d, (round(d.shape[1] * e), round(d.shape[0] * e)), interpolation=cv2.INTER_CUBIC), 0, 1)

def manchas(d):
    n, _, st, _ = cv2.connectedComponentsWithStats((d >= .46).astype(np.uint8), connectivity=8)
    return sorted(((int(x), int(x + w - 1), y + (h - 1) / 2, int(h)) for x, y, w, h, a in st[1:] if ALTO * .6 < h < ALTO * 1.55 and 2 <= w < ALTO * 14 and a > 6), key=lambda m: (m[0], m[2]))

def recta(r):
    cx = [(q[0] + q[1]) / 2 for q in r]; mx = sum(cx) / len(r); my = sum(q[2] for q in r) / len(r); s = sum((c - mx) ** 2 for c in cx)
    return mx, my, max(-.15, min(.15, sum((c - mx) * (q[2] - my) for c, q in zip(cx, r)) / s)) if len(r) > 2 and s else 0

def renglones(L):
    """cadenas de letras a la misma altura; de cada una, todos los tramos de palabras seguidas que podrían ser el código"""
    us = [False] * len(L); out = []
    for i, m in enumerate(L):
        if us[i]: continue
        r = [m]; us[i] = True; u = m
        while True:
            s = -1
            for j in range(i + 1, len(L)):
                q = L[j]; g = q[0] - u[1]
                if not us[j] and q[0] > u[0] and g < ALTO * 2.6 and abs(q[2] - u[2]) < ALTO * .34 and abs(q[3] - u[3]) < ALTO * .5: s = j; break
            if s < 0: break
            r.append(L[s]); us[s] = True; u = L[s]
        cad = recta(r); pal = [[r[0]]]
        for a, b in zip(r, r[1:]):
            if b[0] - a[1] > ALTO * .42: pal.append([b])
            else: pal[-1].append(b)
        for a in range(len(pal)):
            t = []
            for b in range(a, len(pal)):
                t = t + pal[b]; x0, x1 = t[0][0], max(q[1] for q in t)
                if x1 - x0 > ALTO * 15: break
                if x1 - x0 < ALTO * 1.3: continue
                mx, my, p = recta(t); hs = sorted(q[3] for q in t)
                if len(t) < 5 and len(r) > 4: p = cad[2]
                out.append(dict(x0=x0, x1=x1, mx=mx, my=my, pend=p, h=hs[len(hs) >> 1], n=len(t)))
    return out

def recorte(d, r):
    """renglón enderezado: 32 de alto, letra de 20, tinta = 1. Devuelve la imagen y su ancho"""
    e = r['h'] / ALTO; w = r['x1'] - r['x0'] + 1; nw = min(ANCHO, round(w / e) + 2 * MED); ex = (w + 2 * MED * e) / nw
    X = r['x0'] - MED * e + (np.arange(nw) + .5) * ex - .5; Y = (np.arange(HR) - HR / 2 + .5) * e
    xx = np.broadcast_to(X, (HR, nw)).astype(np.float32); yy = (r['my'] + r['pend'] * (X - r['mx']) + Y[:, None]).astype(np.float32)
    g = cv2.remap(d, xx, yy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    return g / max(.45, float(g.max())), nw

def pareja(d, W):
    """GO: las dos líneas de código casi no destacan, así que se busca su dibujo entero: dos barras de tinta con huecos alrededor.
    -> borde derecho y centro de la línea de abajo, o None"""
    H, A = d.shape; u = W / 1600; X, Y = .242 * W, H - (.032 + .02) * W; k = lambda v: int(np.floor(v * u + .5))
    xs = np.arange(max(k(112), int(X - .07 * W)), min(A - k(14), int(X + .07 * W)) + 1, 3); ys = np.arange(max(k(58), int(Y - .05 * W)), min(H - k(22), int(Y + .05 * W)) + 1, 2)
    if not len(xs) or not len(ys): return None
    I = np.pad(d, ((1, 0), (1, 0))).cumsum(0, dtype=np.float64).cumsum(1)
    def m(x0, x1, y0, y1):  # tinta media en una caja, para todas las posiciones a la vez
        x0, x1, y0, y1 = xs + k(x0), xs + k(x1), (ys + k(y0))[:, None], (ys + k(y1))[:, None]; return (I[y1, x1] - I[y0, x1] - I[y1, x0] + I[y0, x0]) / ((x1 - x0) * (y1 - y0))
    n, s = m(-92, 0, -9, 9), m(-60, 0, -44, -26); g = (m(-92, 0, -21, -14) + m(-92, 0, 14, 21) + m(-60, 0, -56, -49) + m(5, 13, -44, 9) + m(-110, -98, -9, 9)) / 5
    v = np.minimum(n, s) * .5 + (n + s) * .25 - .9 * g - .05 * (abs(xs - X) + abs(ys - Y)[:, None]) / (.05 * W); i = int(v.argmax())
    return (int(xs[i % len(xs)]), int(ys[i // len(xs)])) if v.flat[i] > .1 else None

def candidatos(d, zona, W):
    """los renglones donde es más probable que esté el código (W: ancho de carta en píxeles de trabajo)"""
    Z = ZONAS[zona]; izq = 'izq' in Z; bordes = [(b - Z['x'][0]) * W for b in Z['izq' if izq else 'der']]; yc = d.shape[0] - (Z['yc'] - Z['y'][0]) * W
    lejos = lambda r: min(abs(r['x0' if izq else 'x1'] - b) for b in bordes)
    R = sorted(renglones(manchas(d)), key=lambda r: lejos(r) / ALTO + .7 * abs(r['my'] - yc) / ALTO - .12 * min(9, (r['x1'] - r['x0']) / ALTO))[:3]
    if zona[:2] == 'go':
        q = pareja(d, W)
        if q: x, y, u = *q, W / 1600; t = dict(x1=x + 3 * u, mx=x, pend=0, h=22 * u); return R[:2] + [dict(t, x0=x - 96 * u, my=y), dict(t, x0=x - 84 * u, my=y - 35.5 * u)]
    if not R: return R
    r = R[0]; h, x0, x1, my = r['h'], r['x0'], r['x1'], r['my']; mete = lambda a, b, y=my: R.append(dict(r, x0=a, x1=b, my=y))
    if zona[:2] == 'go':  # dos líneas, IG-06 encima de 025/068: si solo se ve una, se mira donde tiene que estar la otra
        mete(x1 - 3.4 * h, x1 + .4 * h, my - 1.5 * h); mete(x1 - 4.6 * h, x1 + .4 * h, my + 1.5 * h); mete(x1 - 4.6 * h, x1 + .4 * h)
    elif izq: mete(x0, x0 + 9.6 * h)
    else:  # por si el principio o el final no destacan del fondo
        if x1 - x0 < 7.4 * h: mete(x1 - 8.6 * h, x1)
        if lejos(r) > 1.5 * h: mete(x0 - .3 * h, x0 + 8.3 * h)
    return R
