"""Ejemplos para el lector de códigos: texto sintético con muchas letras y tiras reales alteradas.
Cada ejemplo pasa por el mismo contraste y recorte que hace public/js/lector.js."""
import json, os, random
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont

ALTO, HR, WR = 26, 32, 192
F = 'C:/Windows/Fonts/'
FUENTES = ['arialbd', 'arial', 'calibrib', 'segoeuib', 'tahomabd', 'verdanab', 'trebucbd', 'corbelb', 'ebrimabd', 'malgunbd', 'malgun', 'micross', 'gadugib', 'LeelaUIb', 'consolab', 'tahoma', 'segoeui', 'verdana']
_f = {}

def fuente(rng):
    if rng.random() < .45:  # Bahnschrift estrecha: la más parecida a la de las cartas
        k = ('bahn', rng.choice([400, 500, 600, 700]), rng.choice([75, 80, 87, 100]))
        if k not in _f:
            t = ImageFont.truetype(F + 'bahnschrift.ttf', 64); t.set_variation_by_axes([k[1], k[2]]); _f[k] = t
        return _f[k], rng.uniform(.8, 1.1)
    k = rng.choice(FUENTES)
    if k not in _f: _f[k] = ImageFont.truetype(F + k + '.ttf', 64)
    return _f[k], rng.uniform(.6, 1.0)

def contraste(im, modo):
    a = im.astype(np.float32); L = 255 - a.max(2) if modo else a.min(2)
    k = 2 * round(ALTO * 1.35) + 1
    mu = cv2.boxFilter(L, -1, (k, k), borderType=cv2.BORDER_REPLICATE); q = cv2.boxFilter(L * L, -1, (k, k), borderType=cv2.BORDER_REPLICATE)
    sd = np.sqrt(np.maximum(0, q - mu * mu))
    return np.clip(((L - mu) / (sd + 7) - .15) * 170, 0, 255)

def recorte(d, x0, x1, my, pend, h, mx):
    M = round(ALTO * .55); w = int(round(x1 - x0 + M * 2.6)); H = int(round(h * 1.25 + M * 2))
    X = np.round(x0 - M * 1.3 + np.arange(w)); Y = np.arange(H)[:, None]
    yy = np.round(my + pend * (X - mx) + Y - H / 2).astype(int); xx = np.broadcast_to(X.astype(int), yy.shape)
    ok = (np.abs(Y - H / 2) < h * .72) & (X >= x0 - 5) & (X <= x1 + 5) & (yy >= 0) & (xx >= 0) & (yy < d.shape[0]) & (xx < d.shape[1])
    o = np.full((H, w), 255, np.float32); o[ok] = 255 - d[yy[ok], xx[ok]]
    return entrada(o)

def entrada(o):  # a 32 de alto, blanco de relleno
    H, w = o.shape; nw = min(WR, max(8, round(w * HR / H)))
    r = cv2.resize(o, (nw, HR), interpolation=cv2.INTER_AREA); s = np.full((HR, WR), 255, np.uint8); s[:, :nw] = r
    return s

def color(rng, claro=None):
    c = np.array(cv2.cvtColor(np.uint8([[[rng.randrange(180), rng.randrange(90, 256), rng.randrange(90, 256)]]]), cv2.COLOR_HSV2RGB)[0, 0], np.float32)
    if rng.random() < .15: c = np.full(3, rng.uniform(10, 120), np.float32)
    return c

def estropea(im, rng):
    if rng.random() < .75: im = cv2.GaussianBlur(im, (0, 0), rng.uniform(.25, 1.15))
    if rng.random() < .15:
        k = rng.choice([2, 3, 4]); K = np.zeros((k, k), np.float32); K[k // 2] = 1 / k
        if rng.random() < .5: K = K.T
        im = cv2.filter2D(im, -1, K)
    im = im * rng.uniform(.6, 1.15) + rng.uniform(-12, 18)
    if rng.random() < .3: # brillo que cruza
        h, w = im.shape[:2]; g = np.linspace(rng.uniform(0, 70), rng.uniform(0, 70), w)[None, :, None]; im = im + g
    im = im + np.random.default_rng(rng.randrange(1 << 30)).normal(0, rng.uniform(0, 7), im.shape)
    im = np.clip(im, 0, 255).astype(np.uint8)
    if rng.random() < .6: im = cv2.imdecode(cv2.imencode('.jpg', im, [1, rng.randrange(45, 95)])[1], 1)
    return im

RUIDO = ['TOMY', 'Mitsui & Co., Ltd.', 'BCP 200', 'illust', 'L5/FCIE', 'AP 100', '東京', 'テレビ', 'HP', 'UDI', '///', 'TV TOKYO', 'オレたち', '！」', 'llI', '100', 'BP']
JP = None
def sintetico(txt, rng):
    global JP
    f, est = fuente(rng); neg = txt is None
    if neg:
        txt = rng.choice(RUIDO)
        if any(ord(c) > 255 for c in txt):
            JP = JP or ImageFont.truetype(F + 'YuGothB.ttc', 64); f = JP
    ep = txt.startswith('EP') and rng.random() < .85
    if ep: est = rng.uniform(1.0, 1.5)
    sp = rng.uniform(-2, 7) + (6 if ep else 0)
    caja = f.getbbox('0E'); cap = caja[3] - caja[1]; W = int(sum(f.getlength(c) + sp for c in txt)) + 40
    m = Image.new('L', (W, cap + 60)); d = ImageDraw.Draw(m); x = 20; cajas = []
    for c in txt:
        d.text((x, 30 - caja[1]), c, font=f, fill=255); x += f.getlength(c) * (rng.uniform(.6, 1.1) if c == ' ' else 1) + sp
    m = np.asarray(m, np.float32)
    if rng.random() < .5: # más gruesa o más fina
        m = np.clip((cv2.GaussianBlur(m, (0, 0), 3) - rng.uniform(75, 160)) * 3 + 128, 0, 255)
    hs = rng.uniform(7, 17); e = hs / cap; w2, h2 = max(4, round(m.shape[1] * e * est)), max(4, round(m.shape[0] * e))
    m = cv2.resize(m, (w2, h2), interpolation=cv2.INTER_AREA) / 255
    px, py = round(hs * 2.2), round(hs * 1.7); m = np.pad(m, ((py, py), (px, px)))
    H, W = m.shape; ang = rng.gauss(0, 1.2); A = cv2.getRotationMatrix2D((W / 2, H / 2), ang, 1); m = cv2.warpAffine(m, A, (W, H))
    fondo = np.ones((H, W, 3), np.float32) * color(rng)
    if rng.random() < .5: # otro color en diagonal
        a, b = rng.uniform(-1, 1), rng.uniform(-1, 1); yy, xx = np.mgrid[:H, :W]; fondo[(xx - W * rng.random()) * a + (yy - H / 2) * b > 0] = color(rng)
    if rng.random() < .5: fondo[int(H / 2 + hs * rng.uniform(.85, 1.8)):] = color(rng) * rng.uniform(0, 1)  # borde de la carta
    if rng.random() < .3: cv2.circle(fondo, (int(W - px * .4), int(H / 2)), int(hs * .8), [rng.uniform(150, 255)] * 3, -1)
    oscuro = rng.random() < .22 and not ep
    if oscuro: fondo = 255 - (255 - fondo) * rng.uniform(.15, .6); tinta = np.full(3, rng.uniform(0, 60), np.float32)
    else: fondo = fondo * rng.uniform(.5, 1); tinta = np.full(3, rng.uniform(195, 255), np.float32)
    if ep:
        o = cv2.dilate(m, np.ones((3, 3))); o = cv2.GaussianBlur(o, (0, 0), .6)[..., None]; fondo = fondo * (1 - o) + 15 * o
    al = m[..., None] * rng.uniform(.75, 1); im = estropea(fondo * (1 - al) + tinta * al, rng)
    esc = ALTO / hs * rng.uniform(.88, 1.12); im = cv2.resize(im, None, fx=esc, fy=esc, interpolation=cv2.INTER_CUBIC)
    c = contraste(im, 1 if oscuro else 0); ys, xs = np.where(cv2.resize(m, (im.shape[1], im.shape[0])) > .4)
    if not len(xs): return np.full((HR, WR), 255, np.uint8), ''
    j = lambda s: rng.uniform(-s, s)
    pend = np.tan(-np.radians(ang)); my = im.shape[0] / 2 + j(2.5)
    return recorte(c, xs.min() + j(3), xs.max() + j(3), my, pend + j(.01), hs * esc * rng.uniform(.92, 1.1), im.shape[1] / 2), '' if neg else txt.replace(' ', '')

def real(t, rng):  # t: trozo a color, caja del código dentro, texto
    im, x0, x1, my, pend, hs, txt, modo = t; hh = rng.uniform(7.5, 15); e = min(1, hh / hs)
    if rng.random() < .3: e = 1
    a = im.astype(np.float32)
    if rng.random() < .7:  # otro tono de fondo
        h = cv2.cvtColor(im, cv2.COLOR_RGB2HSV).astype(int); h[..., 0] = (h[..., 0] + rng.randrange(180)) % 180; a = cv2.cvtColor(h.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32)
    ang = rng.gauss(0, 1.2); H, W = a.shape[:2]; cx = (x0 + x1) / 2; A = cv2.getRotationMatrix2D((cx, my), ang, 1)
    a = cv2.warpAffine(a, A, (W, H), borderMode=cv2.BORDER_REPLICATE); a = cv2.resize(a, None, fx=e, fy=e, interpolation=cv2.INTER_AREA); a = estropea(a, rng)
    esc = ALTO / (hs * e) * rng.uniform(.88, 1.12); a = cv2.resize(a, None, fx=esc, fy=esc, interpolation=cv2.INTER_CUBIC); k = e * esc; j = lambda s: rng.uniform(-s, s)
    return recorte(contraste(a, modo), x0 * k + j(3), x1 * k + j(3), my * k + j(2.5), pend - np.tan(np.radians(ang)) + j(.01), hs * k * rng.uniform(.92, 1.1), cx * k), txt

ETIQ = None; REAL = None
def etiquetas():
    s = {x['code']: x['n'] for x in json.load(open('data/app/sets.json', encoding='utf8'))}; o = {'orig': [], 'go': [], 'goc': [], 'ep': []}
    for x in json.load(open('data/app/cards.json', encoding='utf8')):
        c, n, t = x['set'], x['num'], s[x['set']]
        if c.startswith('EP'): o['ep'].append(f'{c}-{n.zfill(3)}')
        elif c.startswith('IG-') and c[3] in 'PA': o['goc'].append(f'{c[3:]}-{n.zfill(3)}')
        elif c.startswith('IG'): o['go'] += [c, f'{n.zfill(3)}/{t:03}']
        elif c[0] in 'YPT' or c.startswith('FFI'): o['orig'].append(f'{c}-{n.zfill(2)}')
        else: o['orig'].append(f'{c}{" " if c != "R2" else "-"}{n.zfill(3 if t > 99 else 2)}/{t}')
    return o

def texto(rng):
    r = rng.random()
    if r < .10: return None
    if r < .30: return ''.join(rng.choice('0123456789-/IGSEPDRYFTAB' if rng.random() < .3 else '0123456789') for _ in range(rng.randrange(3, 10)))
    t = rng.choice(ETIQ[rng.choices(['orig', 'go', 'goc', 'ep'], [5, 3, .6, 2])[0]])
    if rng.random() < .06 and '/' in t: t = t.replace('/', rng.choice('AB') + '/')
    if rng.random() < .3: t = ''.join(rng.choice('0123456789') if c.isdigit() and rng.random() < .5 else c for c in t)
    return t

def lote(a):
    global ETIQ, REAL
    semilla, n, p = a; rng = random.Random(semilla); ETIQ = ETIQ or etiquetas()
    if p and REAL is None: REAL = np.load(p, allow_pickle=True)['t']
    X = np.zeros((n, HR, WR), np.uint8); T = []
    for i in range(n):
        if p and rng.random() < .5: x, t = real(REAL[rng.randrange(len(REAL))], rng)
        else: x, t = sintetico(texto(rng), rng)
        X[i] = x; T.append(t)
    return X, T
