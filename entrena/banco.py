"""Banco de escenas completas con cartas de prueba (o de validación): móvil, webcam de 1280x720 y webcam de 640x480.
python entrena/banco.py escaneos/ letras.npz carpeta prueba|val cartas_por_serie miradas"""
import json, os, random, sys, cv2, numpy as np
from multiprocessing import Pool
from PIL import Image
import escenas as E, gen
from escaneos import lista
from escenas import U

PERFILES = {'movil': (1080, 1440, .6, .86, 'movil'), 'webcam720': (1280, 720, .22, .385, 'webcam'), 'webcam480': (640, 480, .27, .52, 'webcam')}
S = {x['code']: x['n'] for x in json.load(open('data/app/sets.json', encoding='utf8'))}
def carta(p, x, r, GL):
    """el escaneo de pie y a 1000 de ancho. En los pequeños (GO) el código no se lee: se vuelve a pintar en su sitio con letras de otras cartas"""
    im = Image.open(p).convert('RGB'); w0 = min(im.size)
    if im.width > im.height: im = im.rotate(90, expand=True)
    im = np.asarray(im.resize((1000, 1400), Image.LANCZOS))
    if w0 > 700 or not x['set'].startswith('IG'): return im, w0
    im = np.rot90(im, -1).copy() if x['land'] else im.copy(); W = 1000; H = im.shape[0]; der = 1.097 if x['land'] else .692; promo = x['set'][3] in 'PA'; n = x['num'].zfill(3)
    L = [(f"{x['set'][3:]}-{n}", .057)] if promo else [(x['set'], .067), (f"{n}/{S[x['set']]:03}", .0445)]
    for t, y in L:
        X, Y = int(der * W), int(H - y * W); q = im[Y - 10:Y + 11, X - 78:X + 6].astype(np.float32); fondo = np.median(q[:, :12].reshape(-1, 3), 0) if not promo else np.median(q.reshape(-1, 3), 0); borra = np.zeros(im.shape[:2], np.float32); borra[Y - 11:Y + 11, X - (72 if '/' in t or promo else 50):X + 3] = 1; borra = cv2.GaussianBlur(borra, (0, 0), 1.5)[..., None]
        z = im.astype(np.float32) * (1 - borra) + fondo * borra; m, cj = gen.letras(t, 11.5, r, .85, gen.cabe(t, GL, r) == t and GL or None); gen.pinta(z, m, X - cj[-1][2], Y, [235] * 3 if fondo.mean() < 190 else [40] * 3, U(r, .75, 1)); im = np.clip(z, 0, 255).astype(np.uint8)
    return (np.rot90(im).copy() if x['land'] else im), w0

def hace(a):
    d, x, GL, sal, mir, sem, n0 = a; r = random.Random(sem); cv2.setNumThreads(2); gen.ETIQ = gen.ETIQ or gen.etiquetas(); out = []; c, w0 = carta(f'{d}/{x["f"]}', x, r, GL)
    for perfil, (W, H, a, b, tipo) in PERFILES.items():
        an = U(r, a, b) * W; q0 = E.esquinas(r, W, H, an, r.gauss(0, 4), .6); f0 = cv2.resize(E.fondo(r, W // 2, H // 2, []), (W, H)); esp = tipo == 'webcam' and r.random() < .3; st = r.random(); fr = []; m0 = max(0, *(-q0.min(0)), *(q0.max(0) - [W, H]))
        for k in range(mir):  # la misma escena vista varias veces: tiembla la mano y cambia un poco la luz
            q = q0 + np.array([r.gauss(0, .012 * an), r.gauss(0, .012 * an)]) + np.array([[r.gauss(0, .003 * an) for _ in range(2)] for _ in range(4)]); _, bb, m = E.pone(f0, c, q, r); im = f0 * (1 - m[..., None]) + bb * m[..., None]; im = E.camara(E.luces(im, q, m, random.Random(st), W, H, .8), random.Random(st + k // 2), tipo)
            if esp: im = im[:, ::-1]
            f = f'{n0 + len(out)}_{k}.jpg'; Image.fromarray(np.ascontiguousarray(im)).save(f'{sal}/{f}', quality=92); fr.append(dict(f=f, q=[[float(W - p[0] if esp else p[0]), float(p[1])] for p in q]))
        out.append(dict(id=x['id'], claves=x['claves'], set=x['set'], land=x['land'], perfil=perfil, espejo=esp, ancho=float(an), escaneo=w0, fr=fr))
    return out

if __name__ == '__main__':
    d, let, sal, parte, por, mir = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6]); os.makedirs(sal, exist_ok=True); gen.ETIQ = gen.etiquetas(); GL = np.load(let, allow_pickle=True)['glifos'].item()[0]['clasica']; r = random.Random(77); G = {}
    for x in lista(d):
        if x['parte'] == parte and x['cara'] == 'a' and os.path.exists(f'{d}/{x["f"]}'): G.setdefault(x['set'], []).append(x)
    tarea = [(d, x, GL, sal, mir, r.random(), 3 * n) for n, x in enumerate(x for s, l in G.items() for x in r.sample(l, min(por, len(l))))]
    with Pool(int(os.environ.get('PROCESOS', 6))) as p: out = sum(p.imap(hace, tarea), [])
    json.dump(out, open(f'{sal}/banco.json', 'w')); print(len(out), 'casos de', len({o['id'] for o in out}), 'cartas')
