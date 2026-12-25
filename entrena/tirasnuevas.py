"""Tiras de entrenamiento sacadas de los escaneos grandes. El código se sabe por el nombre del archivo; dónde está exactamente lo dice un lector ya entrenado.
python entrena/tirasnuevas.py escaneos/ modelo.pt salida.npz [minimo de ancho]"""
import json, sys, cv2, numpy as np, torch
from PIL import Image
from escaneos import lista
from gen import familia, zona
from prepara import alinea
from red import ABC, Red
from tira import ALTO, candidatos, contraste, recorte

def formas(c, n):  # lo mismo que impreso() en lector.js
    s, k = c['set'], c['num']; n2, n3, t = k.zfill(2), k.zfill(3), str(n).zfill(3)
    if s.startswith('EP'): return [[f'{s}-{n3}']]
    if s[:4] in ('IG-P', 'IG-A'): return [[f'{s[3:]}-{n3}', f'{s[3:]}-{n3}A', f'{s[3:]}-{n3}B']]
    if s.startswith('IG'): return [[s], [f'{n3}/{t}', f'{n3}A/{t}', f'{n3}B/{t}']]
    if s[0] in 'YPT' or s.startswith('FFI'): return [[f'{s}-{n2}', f'{s}-{n2}A', f'{s}-{n2}B']]
    g = '-' if s == 'R2' else ''
    return [[f'{s}{g}{n3}/{n}', f'{s}{g}{n3}A/{n}', f'{s}{g}{n3}B/{n}'] if n > 99 else [f'{s}{n2}/{n}', f'{s}{n2}A/{n}', f'{s}{n3}A/{n}', f'{s}{n2}B/{n}', f'{s}{n3}B/{n}']]

def fam_de(x): return ('go' + 'H' * x['land']) if x['set'].startswith('IG') else familia(x['id'], x['land'])
def tira(im, fam, land):
    H, W = im.shape[:2]; c = min(W, H); k = c / 1300; dx = 0 if fam == 'playca' else W * .45 if fam[:2] == 'go' else W - 640 * k; dy = H - 122 * k; return im[round(dy):round(dy + 118 * k), round(dx):round(dx + 640 * k)]
def cajas(t, fam, land, F, red):
    z, h0, A, W = zona(t, fam, land); f = ALTO / h0; B = np.linalg.inv(A); o = []
    P = []
    for m in (0, 1):
        d = contraste(z, h0, m)
        for r in candidatos(d, fam, W * f):
            g, nw = recorte(d, r); x = np.zeros((32, (nw + 9) & ~1), np.float32); x[:, :nw] = g
            with torch.no_grad(): P.append((m, r, nw, red(torch.from_numpy(x)[None, None])[:, 0].numpy()))
    for fs in F:
        b = max(((*alinea(p, [ABC.index(k) + 1 for k in q]), m, r, nw, q) for m, r, nw, p in P for q in fs if len(p) > 2 * len(q)), key=lambda v: v[0] - 3 * v[-1].rstrip('0123456789/').endswith(('A', 'B')) if v[-1][-1] not in 'AB' else v[0] - 3, default=None)
        if not b or b[0] < -9 or None in b[1]: return b and b[0], None
        lp, c, m, r, nw, q = b; av = np.median(np.diff(c)) if len(c) > 1 else 5; e = (r['x1'] - r['x0'] + 1 + 16 * r['h'] / ALTO) / nw; X = lambda v: r['x0'] - 8 * r['h'] / ALTO + (2 * v + 1) * e
        x0, x1 = X(c[0] - av * .55), X(c[-1] + av * .55); y = r['my'] + r['pend'] * ((x0 + x1) / 2 - r['mx']); p, u = (B @ [x0 / f, y / f, 1])[:2], (B @ [x1 / f, y / f, 1])[:2]; o.append(dict(t=q, x0=float(p[0]), x1=float(u[0]), my=float(p[1]), h=float(r['h'] / f / A[0, 0]), pend=r['pend'], modo=m, lp=float(lp)))
    return min(b['lp'] for b in o), o

if __name__ == '__main__':
    torch.set_num_threads(1); cv2.setNumThreads(1); d, mod, sal = sys.argv[1:4]; minimo = int(sys.argv[4]) if len(sys.argv) > 4 else 700; red = Red(); red.load_state_dict(torch.load(mod, map_location='cpu')); red.eval(); S = {x['code']: x['n'] for x in json.load(open('data/app/sets.json', encoding='utf8'))}; out, mal = [], []
    import os
    for x in lista(d):
        p = f'{d}/{x["f"]}'
        if not os.path.exists(p): continue
        im = Image.open(p)
        if min(im.size) < minimo: continue
        im = im.convert('RGB'); im = im.rotate(-90, expand=True) if x['land'] and im.width < im.height else im; fam = fam_de(x); t = tira(np.asarray(im), fam, x['land']); lp, c = cajas(t, fam, x['land'], formas(x, S[x['set']]), red)
        (out.append((t.copy(), fam, c, x['land'], x['id'], x['parte'], x['f'], lp)) if c else mal.append((x['f'], fam, lp)))
    o = np.empty(len(out), object); o[:] = out if len(out) != 1 else [out[0]]; np.savez(sal, tiras=o); print(len(out), 'tiras;', len(mal), 'sin encontrar', mal[:12])
