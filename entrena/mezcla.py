"""python mezcla.py carpetaA carpetaB pesoB salida: promedia dos entrenamientos (B tiene que venir de seguir A). Suele leer mejor que cualquiera de los dos."""
import os, shutil, sys, torch
a, b, w, s = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]; os.makedirs(s, exist_ok=True); shutil.copy(f'{b}/anchos.json', s)
for k in range(4):
    A, B = (torch.load(f'{d}/f{k}.pt', map_location='cpu') for d in (a, b)); torch.save({n: v * (1 - w) + B[n] * w if v.is_floating_point() else B[n] for n, v in A.items()}, f'{s}/f{k}.pt')
