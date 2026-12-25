"""python entrena.py reales.npz carpeta minutos [anchos|-] [carpeta de la que seguir]
Entrena cuatro redes a la vez con ejemplos recién hechos: f0, f1 y f2 dejan fuera un tercio de las cartas reales
(con ellas se miden las que no han visto) y f3 las usa todas; esa es la que va a la app.
Con REDES=1 solo se entrena f0, que deja fuera el grupo 0: es lo que toca con los datos de reune.py.
Al principio aprende una sola con ejemplos inventados, y luego se copia a las cuatro."""
import json, os, sys, time
os.environ.setdefault('OPENCV_FOR_THREADS_NUM', '1')
from multiprocessing import Pool
import numpy as np

def main():
    import torch, gen; from red import Red, ABC; torch.set_num_threads(2)
    p, sal, mins = sys.argv[1], sys.argv[2], float(sys.argv[3]); c = tuple(map(int, sys.argv[4].split(','))) if len(sys.argv) > 4 and sys.argv[4] != '-' else (16, 32, 48, 72, 72); ini = sys.argv[5] if len(sys.argv) > 5 else None
    os.makedirs(sal, exist_ok=True); json.dump(c, open(sal + '/anchos.json', 'w')); N, B, NB = 90000, 128, 400; ix = {q: i + 1 for i, q in enumerate(ABC)}; rng = np.random.default_rng(0)
    X = np.zeros((N, 32, 256), np.uint8); A = np.zeros(N, np.int16); G = np.zeros(N, np.int8); Y = [None] * N; n = 0; semilla = int(time.time()) * 1000; t0 = time.time()
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'; NR = int(os.environ.get('REDES', 4)); ms = [Red(c).to(dev) for _ in range(NR)]; em = [{k: v.detach().clone() for k, v in m.state_dict().items()} for m in ms]
    if ini:
        for k in range(NR): ms[k].load_state_dict(torch.load(ini if ini.endswith('.pt') else f'{ini}/f{k}.pt', map_location=dev)); em[k] = {a: v.detach().clone() for a, v in ms[k].state_dict().items()}
    os_ = [torch.optim.AdamW(m.parameters(), lr=1e-3, weight_decay=2e-3) for m in ms]; L = torch.nn.CTCLoss(zero_infinity=True); print(sum(q.numel() for q in ms[0].parameters()), 'pesos', dev, flush=True)
    with Pool(int(os.environ.get('PROCESOS', 7))) as pool:
        cola = []; it = 0; copiada = bool(ini); per = [0.] * 4; torch.backends.cudnn.benchmark = True
        while True:
            t = time.time() - t0; f = t / (mins * 60)
            if f >= 1: break
            while len(cola) < 16: semilla += 1; cola.append(pool.apply_async(gen.lote, ((semilla, NB, p),)))
            for q in [q for q in cola if q.ready()]:
                cola.remove(q); x, a, y, g = q.get(); k = np.arange(n, n + len(y)) % N; X[k], A[k], G[k] = x, a, g
                for i, s in zip(k, y): Y[i] = [ix[z] for z in s]
                n += len(y)
            lleno = min(n, N)
            if lleno < 8000: time.sleep(.2); t0 = time.time(); continue
            lr = (1.8e-3 if ini else 3e-3) * min(1, it / 300 + .05) * (.5 * (1 + np.cos(np.pi * min(1, f))) + .01)
            sola = f < .4 and not ini
            if not sola and not copiada:
                copiada = True; it2 = it
                for k in range(1, NR): ms[k].load_state_dict(ms[0].state_dict()); os_[k].load_state_dict(os_[0].state_dict()); em[k] = {a: v.clone() for a, v in em[0].items()}
            for k, (m, o) in enumerate(zip(ms, os_)):
                if sola and k: break
                i = rng.integers(0, lleno, B * 3); i = i[G[i] == -1 if sola else G[i] != k][:B]; w = int(min(256, A[i].max() + 8)) // 2 * 2; x = torch.from_numpy(X[i][:, None, :, :w]).to(dev, non_blocking=True).float() / 255; y = [Y[j] for j in i]
                for q in o.param_groups: q['lr'] = lr
                m.train()
                lp = m(x)
                l = L(lp, torch.tensor(sum(y, []), dtype=torch.long), torch.full((len(y),), lp.shape[0]), torch.tensor([len(q) for q in y])); o.zero_grad(set_to_none=True); l.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(), 2); o.step(); per[k] += l.item()
                d = min(.998, it / (it + 200))
                with torch.no_grad():
                    for a, v in m.state_dict().items(): em[k][a].lerp_(v, 1 - d) if v.is_floating_point() else em[k][a].copy_(v)
            it += 1
            if it % 500 == 0 or f > .999:
                r = []
                for k in range(min(3, NR)):  # renglones reales de cartas que esa red no ha visto
                    v = Red(c).to(dev); v.load_state_dict(em[k]); v.eval(); i = np.flatnonzero(G[:lleno] == k)[-3000:]; i = np.array([j for j in i if Y[j]]); bien = 0
                    for b in np.array_split(i, 8):
                        with torch.no_grad(): z = v(torch.from_numpy(X[b][:, None]).to(dev).float() / 255).argmax(2).T.tolist()
                        for s_, j in zip(z, b): bien += [q for q, u in zip(s_, [0] + s_) if q and q != u] == Y[j]
                    r.append(bien / len(i))
                print(it, f'{t / 60:.1f} min', n, 'ejemplos', 'pérdida', *(f'{q / 500:.3f}' for q in per), 'exactas fuera', *(f'{q:.3f}' for q in r), flush=True); per = [0.] * 4
                for k in range(NR): torch.save(em[k], f'{sal}/f{k}.pt')
        pool.terminate()
    for k in range(NR): torch.save(em[k], f'{sal}/f{k}.pt')
    print('fin', it)
if __name__ == '__main__': main()
