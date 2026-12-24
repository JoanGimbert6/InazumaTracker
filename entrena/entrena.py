import json, sys, time, os
os.environ.setdefault('OPENCV_FOR_THREADS_NUM', '1')
from multiprocessing import Pool
import numpy as np

def main():
    import torch, gen; from red import Red, ABC
    n, ep, sal, real, ini = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], (sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != '-' else None), (sys.argv[5] if len(sys.argv) > 5 else None)
    lr = float(sys.argv[6]) if len(sys.argv) > 6 else 4e-3
    t0 = time.time(); B = 600; s0 = int(time.time())
    with Pool(9) as p: R = p.map(gen.lote, [(s0 + i, B, real) for i in range(n // B)], chunksize=2)
    X = np.concatenate([r[0] for r in R]); T = sum((r[1] for r in R), []); print(len(T), 'ejemplos', round(time.time() - t0), 's', flush=True)
    torch.set_num_threads(9); m = Red()
    if ini: m.load_state_dict(torch.load(ini))
    print(sum(q.numel() for q in m.parameters()), 'pesos'); X = torch.from_numpy(X); ix = {c: i + 1 for i, c in enumerate(ABC)}
    Y = [torch.tensor([ix[c] for c in t if c in ix], dtype=torch.long) for t in T]; nv = 1200; N = len(T) - nv; bs = 96
    o = torch.optim.AdamW(m.parameters(), lr=lr, weight_decay=1e-3); sch = torch.optim.lr_scheduler.OneCycleLR(o, lr, total_steps=ep * (N // bs) + 1, pct_start=.15 if ini is None else .05)
    L = torch.nn.CTCLoss(zero_infinity=True); f = lambda i: (1 - X[i].float().unsqueeze(1) / 255)
    def dec(lp): 
        o = []
        for r in lp.argmax(2).T.tolist():
            s, u = '', 0
            for k in r:
                if k and k != u: s += ABC[k - 1]
                u = k
            o.append(s)
        return o
    for e in range(ep):
        m.train(); P = torch.randperm(N); tot = 0
        for b in range(N // bs):
            i = P[b * bs:(b + 1) * bs]; y = [Y[k] for k in i.tolist()]; lp = m(f(i)); l = L(lp, torch.cat(y), torch.full((bs,), lp.shape[0]), torch.tensor([len(q) for q in y]))
            o.zero_grad(); l.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(), 2); o.step(); sch.step(); tot += l.item()
        m.eval()
        with torch.no_grad(): d = dec(m(f(torch.arange(N, N + nv))))
        ok = sum(a == b for a, b in zip(d, T[N:])) / nv; print(f'época {e + 1} pérdida {tot / (N // bs):.3f} líneas exactas {ok:.3f} {time.time() - t0:.0f}s', flush=True); torch.save(m.state_dict(), sal)
if __name__ == '__main__': main()
