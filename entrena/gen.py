"""Ejemplos para el lector de códigos. Salen de tiras: el borde de abajo de una carta con su código y todo lo que lo rodea.
Unas son inventadas (muchas letras) y otras reales alteradas, a veces con otro código pintado encima.
Cada tira pasa por el mismo contraste, renglones y recorte que en el móvil (tira.py = public/js/lector.js)."""
import json, random
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont
from tira import ALTO, HR, ANCHO, MED, ZONAS, contraste, manchas, candidatos, recorte

W0 = 1215  # ancho de carta en las tiras; miden 598x110
F = 'C:/Windows/Fonts/'
FUENTES = ['arialbd', 'arial', 'calibrib', 'segoeuib', 'tahomabd', 'verdanab', 'trebucbd', 'corbelb', 'ebrimabd', 'malgunbd', 'malgun', 'micross', 'gadugib', 'LeelaUIb', 'consolab', 'tahoma', 'segoeui', 'verdana']
_f = {}

def familia(id, land): return 'go' if id.startswith('IG') else 'playcaS' if id.startswith('EPS') else 'playca' if id.startswith('EP') else 'clasicaH' if land else 'clasica'

# ---- letras: máscaras con la caja de cada una ----
def fuente(rng):
    if rng.random() < .5:  # Bahnschrift estrecha: la más parecida a la de las cartas
        k = ('bahn', rng.choice([300, 400, 500, 600, 700]), rng.choice([75, 80, 87, 100]))
        if k not in _f: t = ImageFont.truetype(F + 'bahnschrift.ttf', 64); t.set_variation_by_axes([k[1], k[2]]); _f[k] = t
        return _f[k], rng.uniform(.8, 1.1)
    k = rng.choice(FUENTES)
    if k not in _f: _f[k] = ImageFont.truetype(F + k + '.ttf', 64)
    return _f[k], rng.uniform(.6, 1.0)

def letras(txt, cap, rng, ancho=1, glifos=None):
    """máscara 0..1 con mayúsculas de cap píxeles y [(letra, x0, x1)]; el centro de la letra cae en el centro de la máscara"""
    sp = rng.uniform(-.03, .12) * cap; hueco = cap * rng.uniform(.28, .6); H = int(cap * 2) | 1; x = 3.; cajas = []
    if glifos:
        fino = rng.uniform(0, .45); m = np.zeros((H, int(cap * 1.4 * len(txt) + 20)), np.float32)
        for c in txt:
            if c == ' ': x += hueco; continue
            g = rng.choice(glifos[c]); e = cap / 20; g = np.clip((g - fino) * (1 + fino), 0, 1); g = cv2.resize(g, (max(2, round(g.shape[1] * e)), max(2, round(g.shape[0] * e))), interpolation=cv2.INTER_AREA if e < 1 else cv2.INTER_CUBIC)
            y = (H - g.shape[0]) // 2; X = round(x); q = m[max(0, y):y + g.shape[0], X:X + g.shape[1]]; np.maximum(q, g[max(0, -y):, :q.shape[1]][:q.shape[0]], out=q); cajas.append((c, X, X + g.shape[1])); x += g.shape[1] + sp + cap * .05
        return np.clip(m[:, :int(x) + 3], 0, 1), cajas
    f, est = fuente(rng); est *= ancho; K = 48 / 64; caja = f.getbbox('0E'); alto = caja[3] - caja[1]; e = cap / alto; px = [(c, f.getlength(c)) for c in txt]
    A = int(sum(w for _, w in px) + 64 * 1.2 * txt.count(' ') + 40 + len(txt) * 12); I = Image.new('L', (A, alto * 2)); d = ImageDraw.Draw(I); u = 8.
    for c, w in px:
        if c == ' ': u += hueco / e / est; continue
        d.text((u, alto / 2 - caja[1]), c, font=f, fill=255); cajas.append((c, u * e * est, (u + w) * e * est)); u += w + sp / e
    m = np.asarray(I, np.float32)[:, :int(u) + 8]
    if rng.random() < .5: m = np.clip((cv2.GaussianBlur(m, (0, 0), 3) - rng.uniform(75, 160)) * 3 + 128, 0, 255)  # más gruesa o más fina
    return cv2.resize(m, (max(4, round(m.shape[1] * e * est)), H), interpolation=cv2.INTER_AREA) / 255, cajas

def pinta(im, m, x, cy, tinta, a=1., contorno=None):
    """pone la máscara m con su esquina izquierda en x y el centro en cy"""
    x, y = round(x), round(cy - m.shape[0] / 2)
    if contorno is not None: o = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3))), (0, 0), .8); pinta(im, np.clip(o * 1.3, 0, 1), x, cy, contorno)
    a0, a1, b0, b1 = max(0, y), min(im.shape[0], y + m.shape[0]), max(0, x), min(im.shape[1], x + m.shape[1])
    if a0 < a1 and b0 < b1: q = m[a0 - y:a1 - y, b0 - x:b1 - x, None] * a; im[a0:a1, b0:b1] = im[a0:a1, b0:b1] * (1 - q) + np.asarray(tinta, np.float32) * q

def color(rng, s=(90, 256), v=(90, 256)):
    if rng.random() < .15: return np.full(3, rng.uniform(10, 235), np.float32)
    return np.array(cv2.cvtColor(np.uint8([[[rng.randrange(180), rng.randrange(*s), rng.randrange(*v)]]]), cv2.COLOR_HSV2RGB)[0, 0], np.float32)

def balon(im, x, y, r, rng):
    c = np.full(3, rng.uniform(170, 255), np.float32) if rng.random() < .6 else np.array([rng.uniform(200, 255), rng.uniform(150, 200), rng.uniform(20, 120)], np.float32)
    cv2.circle(im, (round(x), round(y)), round(r), c.tolist(), -1, cv2.LINE_AA); a0 = rng.uniform(0, 6.3)
    for k in range(6): a = a0 + k * 1.257; q = 0 if k == 5 else .8; cv2.circle(im, (round(x + q * r * np.cos(a)), round(y + q * r * np.sin(a))), max(1, round(r * .33)), [rng.uniform(0, 70)] * 3, -1, cv2.LINE_AA)

# ---- textos ----
ETIQ = None
def etiquetas():
    s = {x['code']: x['n'] for x in json.load(open('data/app/sets.json', encoding='utf8'))}; o = {'clasica': [], 'go': [], 'goc': [], 'playca': []}
    for x in json.load(open('data/app/cards.json', encoding='utf8')):
        c, n, t = x['set'], x['num'], s[x['set']]
        if c.startswith('EP'): o['playca'].append(f'{c}-{n.zfill(3)}')
        elif c.startswith('IG-') and c[3] in 'PA': o['goc'].append(f'{c[3:]}-{n.zfill(3)}' + ('AB'[hash(n) % 2] if hash(n + c) % 4 == 0 else ''))
        elif c.startswith('IG'): o['go'].append((c, f'{n.zfill(3)}/{t:03}'))
        elif c[0] in 'YPT' or c.startswith('FFI'): o['clasica'].append(f'{c}-{n.zfill(2)}')
        else: o['clasica'].append(f'{c}{" " if c != "R2" else "-"}{n.zfill(3 if t > 99 else 2)}/{t}')
    return o

def texto(rng, fam):
    """una línea (o dos en GO). Muchos números al azar para que lea lo que ve y no lo que espera"""
    t = rng.choice(ETIQ[fam]); r = rng.random(); az = lambda s, p: ''.join(rng.choice('0123456789') if c.isdigit() and rng.random() < p else c for c in s)
    if fam == 'go': return (az(t[0], .5 if r < .5 else 0), az(t[1], .6 if r < .8 else 0).replace('/', 'A/' if rng.random() < .1 else '/'))
    if fam != 'playca' and rng.random() < .06: t = t.replace('/', rng.choice('AAB') + '/') if '/' in t else t + 'A'
    if r < .12: return ''.join(rng.choice('0123456789-/IGSEPDRYFTAB' if rng.random() < .3 else '0123456789') for _ in range(rng.randrange(4, 10)))
    if r < .75: return az(t, rng.choice([.3, .6, 1]))
    return t

def cabe(t, lib, rng):  # cambia las letras que no hay en lib
    ok = [c for c in lib if c.isdigit()] or ['0']; return ''.join(c if c in lib or c == ' ' else rng.choice(ok) for c in t)

# ---- tiras inventadas ----
def inventada(rng, glifos=None):
    """-> tira RGB float, familia, líneas [(cajas, y, pendiente)]"""
    fam = rng.choices(['clasica', 'go', 'goc', 'playca'], [4.5, 4, .5, 1.5])[0]; glifos = glifos and glifos.get('playca' if fam == 'playca' else 'clasica'); glifos = glifos or None; haz = lambda t: cabe(t, glifos, rng) if glifos else t; H, W = 110, 598; im = np.ones((H, W, 3), np.float32) * color(rng); yy, xx = np.mgrid[:H, :W]
    for _ in range(rng.randrange(0, 4)): im[(xx - W * rng.random()) * rng.uniform(-1, 1) + (yy - H * rng.random()) * rng.uniform(-1, 1) > rng.uniform(0, 60)] = color(rng)
    if rng.random() < .2: im += cv2.GaussianBlur(RUIDO[rng.randrange(500):, rng.randrange(800):][:H, :W] * 255, (0, 0), rng.uniform(2, 9)) * rng.uniform(.3, 2)
    im = np.clip(im, 0, 255); oscuro = rng.random() < (.2 if fam != 'playca' else 0); V = rng.uniform(.45, 1)
    im = 255 - (255 - im) * rng.uniform(.1, .5) if oscuro else im * V; tinta = np.full(3, rng.uniform(0, 70) if oscuro else rng.uniform(190, 255), np.float32); al = rng.uniform(.5 if fam[:2] == 'go' else .65, 1); L = []
    def pon(m, cj, x, y, **k): pinta(im, m, x, y, tinta, al, **k); L.append(([(c, x + a, x + b) for c, a, b in cj], y))
    if fam == 'clasica':
        t = haz(texto(rng, fam)); y = rng.uniform(38, 80); cap = rng.uniform(12.5, 16); b = y + rng.uniform(13, 24)
        if rng.random() < .85: im[round(b):] = color(rng) * rng.uniform(0, 1)
        m, cj = letras(t, cap, rng, glifos=glifos); x = rng.uniform(478, 512) - cj[-1][2]; q = rng.random()
        if q < .85: r = cap * rng.uniform(.9, 1.15); balon(im, x + cj[-1][2] + r + cap * rng.uniform(.7, 1.6), y, r, rng)
        if rng.random() < .7: c, _ = letras(rng.choice(['©TOMY', '©Mitsui & Co., Ltd.', 'TOKYO ©TOMY ©UDI', 'TV']), cap * rng.uniform(.9, 1.15), rng); pinta(im, c, x - c.shape[1] - rng.uniform(10, 130), y + rng.uniform(-1, 1), tinta, al)
        if rng.random() < .4: c, _ = letras(rng.choice(['HP 100', 'HP 200', 'AP 100', '300']), 45, rng); pinta(im, c, rng.uniform(280, 420), y - rng.uniform(38, 55), [240] * 3, 1, [10, 10, 10])
        pon(m, cj, x, y)
    elif fam == 'goc':  # promos GO: A4-014, una sola línea a la izquierda de BCP
        t = haz(texto(rng, 'goc')); cap = rng.uniform(11, 14); y = rng.uniform(48, 74); x1 = rng.uniform(280, 300); im[round(y + rng.uniform(16, 34)):] = color(rng) * rng.uniform(.2, 1); m, cj = letras(t, cap, rng, .85, glifos)
        c, _ = letras('BCP 200', rng.uniform(28, 45), rng); pinta(im, c, x1 + rng.uniform(14, 40), y, color(rng, v=(180, 256)), 1, [10, 10, 10])
        if rng.random() < .8: balon(im, x1 - cj[-1][2] - rng.uniform(14, 26), y, rng.uniform(9, 15), rng)
        pon(m, cj, x1 - cj[-1][2], y)
    elif fam == 'go':
        s, n = map(haz, texto(rng, 'go')); cap = rng.uniform(11, 14); y = rng.uniform(66, 82); dy = rng.uniform(24, 28); x1 = rng.uniform(284, 300); im[round(y + rng.uniform(12, 20)):] = color(rng) * rng.uniform(.2, 1); st = rng.getstate()
        m2, c2 = letras(n, cap, rng, .85, glifos); rng.setstate(st); m1, c1 = letras(s, cap, rng, .85, glifos)
        c, _ = letras('BCP 200', rng.uniform(28, 45), rng); pinta(im, c, x1 + rng.uniform(14, 40), y - dy * .5, color(rng, v=(180, 256)), 1, [10, 10, 10])
        if rng.random() < .8: balon(im, x1 - c2[-1][2] - rng.uniform(16, 40), y - rng.uniform(4, 14), rng.uniform(10, 16), rng)
        pon(m2, c2, x1 - c2[-1][2], y); pon(m1, c1, x1 - c1[-1][2] + rng.uniform(-3, 3), y - dy)
    else:
        t = haz(texto(rng, 'playca')); y = rng.uniform(48, 82); cap = rng.uniform(15.5, 19); x = rng.uniform(290, 318) if rng.random() < .8 else rng.uniform(85, 110); m, cj = letras(t, cap, rng, rng.uniform(1.1, 1.7), glifos); tinta[:] = rng.uniform(215, 255); al = 1.
        s, _ = letras('*NSD'[rng.randrange(4)], cap * 1.4, rng, 1.6); pinta(im, s, x - s.shape[1] - 4, y, [230, 210, 60], 1, [30, 30, 30])
        c, _ = letras('©L5/FCIE·TX', cap, rng, 1.2); pinta(im, c, x + cj[-1][2] + rng.uniform(8, 60), y, [225] * 3, 1, [60, 60, 60])
        pon(m, cj, x, y, contorno=rng.choice([[15, 15, 15], [30, 30, 60], [70, 60, 60]]))
    if fam == 'goc': fam = 'go'
    if fam == 'clasica' and rng.random() < .15: fam = 'clasicaH'
    return im, fam, [(c, y, 0) for c, y in L]

# ---- tiras reales ----
def cajas_de(b):  # reparte la caja entre las letras: el 1, el guion y la barra son más estrechos
    p = [.62 if c in '1I-/' else 1 for c in b['t']]; w = (b['x1'] - b['x0']) / sum(p); x = b['x0']; o = []
    for c, q in zip(b['t'], p): o.append((c, x, x + q * w)); x += q * w
    return o
def real(rng, r, glifos=None):
    """r: (tira, familia, [cajas con texto]). A veces borra el código y pinta otro del mismo aspecto"""
    tira, fam, bs = r; im = tira.astype(np.float32); L = []
    if rng.random() < .75:
        h = cv2.cvtColor(tira, cv2.COLOR_RGB2HSV).astype(int); h[..., 0] = (h[..., 0] + rng.randrange(180)) % 180; h[..., 1] = np.clip(h[..., 1] * rng.uniform(.6, 1.3), 0, 255); im = cv2.cvtColor(h.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32)
    if rng.random() < .45: return im, fam, [(cajas_de(b), b['my'], b['pend']) for b in bs]
    gl = glifos if glifos and rng.random() < .6 else None; go = texto(rng, 'go') if fam[:2] == 'go' and len(bs) == 2 else None
    for b in bs:
        x0, x1, y, hh = b['x0'], b['x1'], b['my'], b['h']; q = (slice(max(0, int(y - hh * .75)), int(y + hh * .75) + 1), slice(max(0, int(x0 - 3)), int(x1 + 4))); P = im[q]; g = P.mean(2); u = np.percentile(g, 92 if not b['modo'] else 8); tinta = P[(g >= u) if not b['modo'] else (g <= u)].mean(0)
        M = np.zeros(im.shape[:2], np.uint8); M[q] = 1; s = cv2.resize(im.clip(0, 255).astype(np.uint8), None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA); s = cv2.inpaint(s, cv2.resize(M, (s.shape[1], s.shape[0]), interpolation=cv2.INTER_NEAREST), 2, cv2.INPAINT_TELEA); s = cv2.resize(s, (im.shape[1], im.shape[0]), interpolation=cv2.INTER_CUBIC).astype(np.float32)
        f = cv2.GaussianBlur(M.astype(np.float32), (0, 0), 1.2)[..., None]; im = im * (1 - f) + s * f
        t = go[1] if go and '/' in b['t'] else go[0] if go else texto(rng, 'goc' if fam[:2] == 'go' else 'playca' if fam == 'playca' else 'clasica')
        if gl: t = cabe(t, gl, rng)
        cap = hh * rng.uniform(.88, 1.05); m, cj = letras(t, cap, rng, 1.4 if fam == 'playca' else .9, gl); X = x0 if fam == 'playca' else x1 - cj[-1][2]
        pinta(im, m, X, y, tinta, rng.uniform(.75, 1), [15, 15, 15] if fam == 'playca' else None); L.append(([(c, X + a, X + z) for c, a, z in cj], y, 0))
    return im, fam, L

# ---- cámara ----
RUIDO = np.random.default_rng(7).normal(0, 1, (700, 1500, 3)).astype(np.float32)
def camara(im, rng):
    im = im.astype(np.float32)
    if rng.random() < .85: im = cv2.GaussianBlur(im, (0, 0), rng.uniform(.25, 1.3))
    if rng.random() < .18:
        k = rng.choice([2, 3, 4]); K = np.zeros((k, k), np.float32); K[k // 2] = 1 / k; im = cv2.filter2D(im, -1, K if rng.random() < .5 else K.T)
    im = im * rng.uniform(.45, 1.12) + rng.uniform(-10, 25)
    if rng.random() < .35:  # brillo
        h, w = im.shape[:2]; cx, a = rng.uniform(0, w), rng.uniform(30, 190); g = np.exp(-((np.arange(w) - cx) / rng.uniform(15, w)) ** 2)[None, :, None]; im = im + a * g
    if rng.random() < .4: im = im + (im - cv2.GaussianBlur(im, (0, 0), 1.2)) * rng.uniform(.3, 1.6)  # enfoque del móvil
    a, b = rng.randrange(700 - im.shape[0]), rng.randrange(1500 - im.shape[1]); im = im + RUIDO[a:a + im.shape[0], b:b + im.shape[1]] * rng.uniform(0, 8); im = np.clip(im, 0, 255).astype(np.uint8)
    if rng.random() < .65: im = cv2.imdecode(cv2.imencode('.jpg', im[:, :, ::-1], [1, rng.randrange(35, 95)])[1], 1)[:, :, ::-1]
    return im

def zona(im, fam, land, rng=None, esc=1., otra=None):
    """recorta la zona del código como lo hace el móvil. rng: con el pulso de la mano. otra: mira en la zona de otra familia.
    -> imagen, alto de letra, matriz tira->imagen, ancho de carta"""
    k = im.shape[1] / 640; W = 1300 * k; Z = ZONAS[otra or fam]; cw = W * 1.386 if land else W; ch = W if land else W * 1.386
    dx = 0 if fam == 'playca' else cw * .45 if fam[:2] == 'go' else cw - 640 * k; dy = ch - 122 * k; j = (lambda s: rng.uniform(-s, s)) if rng else (lambda s: 0)
    f = 1 + j(.05); Wm = W * f; bx, by = j(.02) * W, j(.02) * W; x = Z['x'][0] * Wm + bx; y = ch + by - Z['y'][1] * Wm; w, h = (Z['x'][1] - Z['x'][0]) * Wm, (Z['y'][1] - Z['y'][0]) * Wm
    e = min(esc, ALTO / (Z['h'] * Wm)); R = cv2.getRotationMatrix2D((im.shape[1] * .6, im.shape[0] / 2), rng.gauss(0, 1.3) if rng else 0, 1); A = np.vstack([R, [0, 0, 1]]); A = np.array([[e, 0, (dx - x) * e], [0, e, (dy - y) * e], [0, 0, 1]]) @ A
    s = im if e > .95 else cv2.GaussianBlur(im, (0, 0), .45 / e); B = A.copy(); B[:2, 2] += A[:2, :2] @ [.5, .5] - .5
    return cv2.warpAffine(s, B[:2].astype(np.float32), (round(w * e), round(h * e)), flags=cv2.INTER_LINEAR, borderValue=[rng.uniform(0, 160)] * 3 if rng else (68,) * 3), Z['h'] * Wm * e, A, Wm * e

def etiqueta(r, L, A, f):
    """qué letras del código caen en el renglón r; None si alguna está a medias"""
    for cj, y, pend in L:
        mx = (cj[0][1] + cj[-1][2]) / 2; P = lambda x: (A @ [x, y + pend * (x - mx), 1])[:2] * f; c = P(mx); h = r['h']; dy = r['my'] + r['pend'] * (c[0] - r['mx']) - c[1]
        a, b = r['x0'] - MED * h / ALTO, r['x1'] + MED * h / ALTO; o = ''; pa, pb = P(cj[0][1])[0], P(cj[-1][2])[0]
        if b < pa + 1 or a > pb - 1 or abs(dy) > h * 1.25: continue
        if abs(dy) > h * .33: return None
        for ch, u, v in cj:
            u, v = P(u)[0], P(v)[0]; q = (min(b, v) - max(a, u)) / (v - u)
            if q > .8: o += ch
            elif q > .2: return None
        return o
    return ''

def recortes(im, fam, land, L, rng, esc):
    z, h0, A, W = zona(im, fam, land, rng, esc); z = camara(z, rng); h0 *= rng.uniform(.93, 1.07); f = ALTO / h0; out = []
    for modo in (0, 1):
        d = contraste(z, h0, modo)
        for r in candidatos(d, fam, W * f):
            t = etiqueta(r, L, A, f)
            if t is None or (not t and rng.random() < .75): continue
            g, nw = recorte(d, r); x = np.zeros((HR, ANCHO), np.uint8); x[:, :nw] = np.round(g * 255); out.append((x, nw, t))
    return out

REAL = GL = POR = None
def prepara(p):  # p: npz con las tiras reales, sus cajas y las letras recortadas, por grupos
    global ETIQ, REAL, GL, POR
    if ETIQ is None: ETIQ = etiquetas()
    if REAL is None: z = np.load(p, allow_pickle=True); REAL, GL = z['reales'].tolist(), z['glifos'].item(); POR = [{f: [x for x in R if x[1] == f] for f in {x[1] for x in R}} for R in REAL]

def lote(a):
    """n renglones -> imágenes, anchos, textos y grupo (-1 inventado, 0..2 el grupo de cartas reales del que sale)"""
    semilla, n, p = a; rng = random.Random(semilla); cv2.setNumThreads(1); prepara(p); X, A, T, G = [], [], [], []
    while len(T) < n:
        q = rng.random(); g = 0 if rng.random() < .07 else 1; fam = None
        if q < .2: g = -1; im, fam, L = inventada(rng); land = fam == 'clasicaH'
        elif q < .45: im, fam, L = inventada(rng, GL[g]); land = fam == 'clasicaH'
        else: r = rng.choice(POR[g][rng.choices([*POR[g]], [{'go': 4, 'goH': .6, 'clasica': 5, 'clasicaH': 1, 'playca': 1.6, 'playcaS': .3}[f] for f in POR[g]])[0]]); im, fam, L = real(rng, r[:3], GL[g].get('playca' if r[1] == 'playca' else 'clasica')); land = r[3]
        im = im.astype(np.float32)
        for _ in range(3):  # tres fotos de cada tira
            for x, w, t in recortes(im, fam, land, L, rng, rng.triangular(.38, 1.15, .7)): X.append(x); A.append(w); T.append(t); G.append(g)
    return np.stack(X), np.array(A, np.int16), T, np.array(G, np.int8)
