"""Dos redes pequeñas: Marco encuentra las cuatro esquinas de la carta y Huella la resume en 64 números.
python entrena/ojo.py escaneos carpeta minutos [carpeta de la que seguir]   (escaneos: lo que deja escaneos.py, sin extensión)"""
import json, os, random, sys, time
os.environ.setdefault('OPENCV_FOR_THREADS_NUM', '1')
from multiprocessing import Pool
import cv2, numpy as np
from escenas import U, camara, escena, fondo

LM, AH, HH = 128, 96, 128  # lado de la entrada de Marco; ancho y alto de la de Huella
_X = _L = None
def carga(p):
    global _X, _L
    if _X is None: cv2.setNumThreads(1); _X = np.load(p + '.npy', mmap_mode='r'); _L = json.load(open(p + '.json'))
    return _X, _L
def recto(im, esq, w=AH, h=HH):
    """la carta enderezada, con el promedio que toca si se reduce"""
    e = np.hypot(*(np.subtract(esq[1], esq[0]))) / w; s = cv2.GaussianBlur(im, (0, 0), .4 * e) if e > 1.25 else im
    return cv2.warpPerspective(s, cv2.getPerspectiveTransform(np.float32(esq), np.float32([[0, 0], [w, 0], [w, h], [0, h]])), (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
def orden(esq):
    """las esquinas como se ven en la imagen: primero la de arriba a la izquierda, en el sentido del reloj"""
    c = esq.mean(0); return np.roll(esq, -int(np.argmin([(p - c) @ np.array([1., 1.4]) for p in esq])), 0)
def ventana(im, x, y, lado, n=LM):
    e = n / lado; s = cv2.GaussianBlur(im, (0, 0), .4 / e) if e < .8 else im
    return cv2.warpAffine(s, np.float32([[e, 0, -x * e], [0, e, -y * e]]), (n, n), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

def suave():  # los que inventan escenas ceden el paso
    import ctypes; ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)

def lote(a):
    semilla, n, p, partes = a; r = random.Random(semilla); X, L = carga(p); ok = [i for i, x in enumerate(L) if x['parte'] in partes]
    M, E, P, V, I = np.zeros((2 * n, LM, LM, 3), np.uint8), np.zeros((2 * n, 8), np.float32), np.zeros(2 * n, np.float32), np.zeros((n, HH, AH, 3), np.uint8), np.zeros(n, np.int64)
    for k in range(n):
        i = r.choice(ok); perfil = 'webcam' if r.random() < .7 else 'movil'; giro = None if r.random() < .8 else r.choice([90, -90, 180]) + r.gauss(0, 7)
        im, q = escena(r, X, i, 320, 320, 320 * U(r, .17, .62), perfil, giro); I[k] = i; lado = np.hypot(*(q[1] - q[0])); c = q.mean(0)
        V[k] = recto(im, q + np.array([[r.gauss(0, .013 * lado) for _ in range(2)] for _ in range(4)]))
        o = orden(q); M[2 * k] = ventana(im, 0, 0, 320); E[2 * k] = (o / 320).ravel(); P[2 * k] = 1
        if r.random() < .3:  # sin carta
            M[2 * k + 1] = camara(cv2.resize(fondo(r, 160, 160, []), (LM, LM)), r, perfil)
        else:  # segunda mirada, ya de cerca
            t = np.ptp(q, 0).max() * U(r, 1.08, 1.7); x, y = c - t / 2 + np.array([U(r, -.1, .1), U(r, -.1, .1)]) * t; M[2 * k + 1] = ventana(im, x, y, t); E[2 * k + 1] = ((o - [x, y]) / t).ravel(); P[2 * k + 1] = 1
    return M, E, P, V, I

def redes():
    import torch.nn as nn
    def cv(i, o, k=3, s=2, p=1): return [nn.Conv2d(i, o, k, s, p, bias=False), nn.BatchNorm2d(o), nn.ReLU()]
    marco = nn.Sequential(*cv(3, 16), *cv(16, 24), *cv(24, 40), *cv(40, 64), *cv(64, 64, s=1), *cv(64, 16, 1, 1, 0), nn.Conv2d(16, 96, 8), nn.ReLU(), nn.Conv2d(96, 9, 1))
    huella = nn.Sequential(*cv(3, 16), *cv(16, 32), *cv(32, 64), *cv(64, 96), *cv(96, 96), nn.Conv2d(96, 64, (4, 3)))
    return marco, huella

def main():
    import torch, torch.nn.functional as F
    torch.set_num_threads(2); p, sal, mins = sys.argv[1], sys.argv[2], float(sys.argv[3]); ini = sys.argv[4] if len(sys.argv) > 4 else None; os.makedirs(sal, exist_ok=True); X, L = carga(p); ref = torch.from_numpy(np.stack([cv2.resize(x, (AH, HH), interpolation=cv2.INTER_AREA) for x in X])); part = np.array([x['parte'] for x in L]); grupo = {}; cl = np.array([grupo.setdefault(x['id'], len(grupo)) for x in L]); dev = 'cuda'; torch.backends.cudnn.benchmark = True
    ms = [m.to(dev) for m in redes()]
    if ini: [m.load_state_dict(torch.load(f'{ini}/{n}.pt', map_location=dev)) for m, n in zip(ms, ('marco', 'huella'))]
    em = [{k: v.detach().clone() for k, v in m.state_dict().items()} for m in ms]; os_ = [torch.optim.AdamW(m.parameters(), lr=1e-3, weight_decay=1e-3) for m in ms]; print([sum(q.numel() for q in m.parameters()) for m in ms], len(L), 'escaneos', {k: int((part == k).sum()) for k in set(part)}, flush=True)
    N, n = 24000, 48; BM, BE, BP, BV, BI = np.zeros((2 * N, LM, LM, 3), np.uint8), np.zeros((2 * N, 8), np.float32), np.zeros(2 * N, np.float32), np.zeros((N, HH, AH, 3), np.uint8), np.zeros(N, np.int64); g = np.random.default_rng(0); tr = np.flatnonzero(part == 'entrena'); T = lambda a: torch.from_numpy(a).to(dev).permute(0, 3, 1, 2).contiguous().float() / 255 - .5
    with Pool(int(os.environ.get('PROCESOS', 8)), suave) as pool:
        val = [pool.apply_async(lote, ((10 ** 6 + i, n, p, ('val',)),)) for i in range(10)]; cola, z, sem, it, t0, ac = [], 0, int(time.time()) * 1000, 0, time.time(), [0, 0, 0]; val = [np.concatenate(q) for q in zip(*[v.get() for v in val])]
        while True:
            f = (time.time() - t0) / 60 / mins
            if f >= 1: break
            while len(cola) < 24: sem += 1; cola.append(pool.apply_async(lote, ((sem, n, p, ('entrena',)),)))
            for q in [q for q in cola if q.ready()]: cola.remove(q); M, E, P, V, I = q.get(); k = np.arange(z, z + n) % N; BV[k], BI[k] = V, I; k2 = np.concatenate([2 * k, 2 * k + 1]); o = np.concatenate([np.arange(0, 2 * n, 2), np.arange(1, 2 * n, 2)]); BM[k2], BE[k2], BP[k2] = M[o], E[o], P[o]; z += n
            ll = min(z, N)
            if ll < 3000: time.sleep(.2); t0 = time.time(); continue
            lr = (1e-3 if ini else 2.5e-3) * min(1, it / 300 + .05) * (.5 * (1 + np.cos(np.pi * f)) + .01)
            for o in os_: [q.update(lr=lr) for q in o.param_groups]
            i = g.integers(0, 2 * ll, 160); y = ms[0].train()(T(BM[i]))[:, :, 0, 0]; pr = torch.from_numpy(BP[i]).to(dev); d = F.smooth_l1_loss(y[:, :8], torch.from_numpy(BE[i]).to(dev), beta=.02, reduction='none').mean(1); l1 = (d * pr).sum() / pr.sum() * 20 + .3 * F.binary_cross_entropy_with_logits(y[:, 8], pr)
            os_[0].zero_grad(); l1.backward(); os_[0].step()
            i = g.integers(0, ll, 160); ex = g.choice(tr, 160); R = np.concatenate([BI[i], ex]); a = ref[R].to(dev).permute(0, 3, 1, 2).contiguous().float() / 255 - .5; a = a * (1 + .1 * torch.randn(len(a), 1, 1, 1, device=dev)) + .04 * torch.randn(len(a), 1, 1, 1, device=dev); e = F.normalize(ms[1].train()(torch.cat([T(BV[i]), a]))[:, :, 0, 0]); s, a = e[:160], e[160:]; c = torch.from_numpy(cl[R]).to(dev); m = c[:160, None] == c[None]; sim = s @ a.T / .06
            l2 = -(torch.logsumexp(sim.masked_fill(~m, -1e4), 1) - torch.logsumexp(sim, 1)).mean(); sim2 = (a[:160] @ s.T) / .06; m2 = c[:160, None] == c[None, :160]; l2 = l2 - (torch.logsumexp(sim2.masked_fill(~m2, -1e4), 1) - torch.logsumexp(sim2, 1)).mean()
            os_[1].zero_grad(); l2.backward(); os_[1].step(); ac[0] += l1.item(); ac[1] += l2.item(); it += 1; w = min(.998, it / (it + 100))
            with torch.no_grad():
                for m_, e_ in zip(ms, em):
                    for k_, v in m_.state_dict().items(): e_[k_].lerp_(v, 1 - w) if v.is_floating_point() else e_[k_].copy_(v)
            if it % 100 == 0 and os.environ.get('MIDE'): print(it, z, f'{time.time() - t0:.0f}s', flush=True)
            if it % 500 == 0:
                q = redes(); [a_.to(dev).eval().load_state_dict(b_) for a_, b_ in zip(q, em)]
                with torch.no_grad():
                    M, E, P, V, I = val; y = torch.cat([q[0](T(b)) for b in np.array_split(M, 8)])[:, :, 0, 0].cpu().numpy(); er = np.abs(y[:, :8] - E).reshape(-1, 4, 2); er = np.hypot(er[..., 0], er[..., 1]).max(1); si = P > 0
                    G = torch.cat([F.normalize(q[1](b.to(dev).permute(0, 3, 1, 2).contiguous().float() / 255 - .5)[:, :, 0, 0]) for b in ref.split(256)]); s = torch.cat([F.normalize(q[1](T(b))[:, :, 0, 0]) for b in np.array_split(V, 8)]) @ G.T; ok = (cl[s.argmax(1).cpu().numpy()] == cl[I]).mean()
                print(it, f'{f * mins:.1f} min', z, f'pérdidas {ac[0] / 500:.3f} {ac[1] / 500:.3f} | esquina peor (mediana, 90 %) entera {np.median(er[::2]):.3f} {np.quantile(er[::2], .9):.3f} cerca {np.median(er[1::2][si[1::2]]):.3f} {np.quantile(er[1::2][si[1::2]], .9):.3f} hay carta {((y[:, 8] > 0) == si).mean():.3f} | huella acierta {ok:.3f} de {len(L)}', flush=True); ac = [0, 0, 0]; [torch.save(b_, f'{sal}/{n_}.pt') for b_, n_ in zip(em, ('marco', 'huella'))]
        pool.terminate()
    [torch.save(b_, f'{sal}/{n_}.pt') for b_, n_ in zip(em, ('marco', 'huella'))]; print('fin', it)
if __name__ == '__main__': main()
