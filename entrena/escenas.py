"""Escenas de cámara inventadas con escaneos de verdad: mesa, manos, fundas, luz, desenfoque, ruido y compresión.
Cada escena da la imagen y las cuatro esquinas de la carta."""
import cv2, numpy as np

RUIDO = np.random.default_rng(3).normal(0, 1, (900, 900, 3)).astype(np.float32)
U = lambda r, a, b: r.uniform(a, b)

def borra(im, s):
    """desenfoque; los muy anchos se hacen en pequeño, que se ve igual y tarda mucho menos"""
    if s < 6: return cv2.GaussianBlur(im, (0, 0), s)
    k = int(s // 3); h, w = im.shape[:2]; return cv2.resize(cv2.GaussianBlur(cv2.resize(im, (max(4, w // k), max(4, h // k)), interpolation=cv2.INTER_AREA), (0, 0), s / k), (w, h), interpolation=cv2.INTER_LINEAR)

def fondo(r, W, H, otros):
    q = r.random(); base = np.array([U(r, 20, 235)] * 3) + np.array([U(r, -45, 45) for _ in range(3)]); im = np.ones((H, W, 3), np.float32) * base.clip(5, 250)
    if q < .3:  # madera
        e = cv2.resize(RUIDO[:r.randrange(20, 90), :3], (W, H), interpolation=cv2.INTER_CUBIC); im += e.mean(2, keepdims=True) * U(r, 5, 30); im += cv2.resize(RUIDO[100:100 + H, :6], (W, H), interpolation=cv2.INTER_LINEAR).mean(2, keepdims=True) * U(r, 2, 12)
        if r.random() < .5: im = cv2.rotate(cv2.resize(im, (H, W)), cv2.ROTATE_90_CLOCKWISE)
    elif q < .55:  # tela, alfombra, granito
        s = r.choice([1, 2, 4, 9, 20]); a = RUIDO[:H // s + 2, :W // s + 2]; im += cv2.resize(a, (W, H), interpolation=cv2.INTER_CUBIC) * U(r, 4, 35)
    elif q < .85:  # habitación: manchas grandes y rectas
        for _ in range(r.randrange(3, 14)):
            c = [U(r, 0, 255) for _ in range(3)]; x, y = r.randrange(W), r.randrange(H)
            if r.random() < .6: p = np.int32([[x + r.randrange(-W, W), y + r.randrange(-H, H)] for _ in range(4)]); cv2.fillPoly(im, [p], c)
            else: cv2.circle(im, (x, y), r.randrange(5, W // 2), c, -1)
        im = cv2.GaussianBlur(im, (0, 0), U(r, .5, 9))
    q = r.random()
    if q < .16:  # camuflaje, piedra, dibujos de tela: manchas de dos o tres colores
        n = r.randrange(4, 60); a = cv2.resize(RUIDO[r.randrange(600):, r.randrange(600):][:n, :n], (W, H), interpolation=cv2.INTER_CUBIC)
        for k in range(r.randrange(1, 3)): im = np.where(a[..., k:k + 1] > U(r, -.3, .6), np.float32([U(r, 0, 255) for _ in range(3)]) * .6 + im * .4, im)
    elif q < .4 and len(otros):  # algo con dibujo muy de cerca: un póster, una alfombra, una tapa
        c = otros[r.randrange(len(otros))]; e = U(r, 1.6, 6) * W / 300; A = cv2.getRotationMatrix2D((r.uniform(40, 260), r.uniform(40, 380)), U(r, -180, 180), e); A[:, 2] += [W / 2 - 150, H / 2 - 210]; im = borra(cv2.warpAffine(c, A, (W, H), borderMode=cv2.BORDER_REFLECT).astype(np.float32), U(r, .3, 7)) * U(r, .4, 1.1)
    elif q < .55:  # estantería, cajas, libros
        for _ in range(r.randrange(8, 40)):
            x, y, w, h = r.randrange(-20, W), r.randrange(-20, H), r.randrange(4, W // 3), r.randrange(4, H // 2); c = [U(r, 0, 255) for _ in range(3)]; cv2.rectangle(im, (x, y), (x + w, y + h), c, -1)
            if r.random() < .4: [cv2.line(im, (x + 3, y + t), (x + w - 3, y + t), [255 - v for v in c], 1) for t in range(4, h - 2, r.randrange(4, 12))]
        im = cv2.GaussianBlur(im, (0, 0), U(r, .3, 3))
    if r.random() < .3 and len(otros):  # más cartas alrededor
        for _ in range(r.randrange(1, 5)):
            c = otros[r.randrange(len(otros))].astype(np.float32); e = U(r, .3, 1.2) * W / 640; A = cv2.getRotationMatrix2D((150, 210), U(r, -180, 180), e); A[:, 2] += [r.uniform(0, W) - 150, r.uniform(0, H) - 210]; cv2.warpAffine(c, A, (W, H), dst=im, borderMode=cv2.BORDER_TRANSPARENT)
    return im

def pone(im, carta, esq, r, fina=False):
    """coloca la carta (con esquinas redondas) en el cuadrilátero esq"""
    h, w = carta.shape[:2]; H, W = im.shape[:2]; P = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(esq)); e = np.hypot(*(np.subtract(esq[1], esq[0]))) / w
    c = cv2.GaussianBlur(carta, (0, 0), .42 / e) if e < .9 else carta
    a = np.zeros((h, w), np.float32); R = int(w * .045); cv2.rectangle(a, (R, 0), (w - R, h), 1, -1); cv2.rectangle(a, (0, R), (w, h - R), 1, -1)
    for x in (R, w - R):
        for y in (R, h - R): cv2.circle(a, (x, y), R, 1, -1)
    b = cv2.warpPerspective(c.astype(np.float32), P, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); m = cv2.warpPerspective(a, P, (W, H), flags=cv2.INTER_LINEAR)
    return P, b, m

def luces(im, esq, m, r, W, H, k=1.):
    """sombra, funda, brillos y dedos"""
    c = np.mean(esq, 0); lado = np.hypot(*(np.subtract(esq[1], esq[0])))
    if r.random() < .35:  # brillo de lámpara o de funda
        for _ in range(r.randrange(1, 3)):
            g = np.zeros((H, W), np.float32); x, y = c + np.array([U(r, -.6, .6), U(r, -.8, .8)]) * lado
            if r.random() < .5: cv2.ellipse(g, (int(x), int(y)), (max(2, int(lado * U(r, .04, .3))), max(2, int(lado * U(r, .03, .2)))), U(r, 0, 180), 0, 360, 1, -1)
            else: d = np.array([np.cos(a := U(r, 0, 3.1)), np.sin(a)]) * lado * 2; cv2.line(g, tuple(int(v) for v in (x, y) - d), tuple(int(v) for v in (x, y) + d), 1, max(1, int(lado * U(r, .02, .22))))
            im = im + borra(g, max(.5, lado * U(r, .01, .1)))[..., None] * U(r, 40, 210) * k * m[..., None]
    if r.random() < .4:  # sombra
        a = U(r, 0, 6.28); yy, xx = np.arange(H, dtype=np.float32)[:, None], np.arange(W, dtype=np.float32)[None]; s = ((xx - c[0]) * np.float32(np.cos(a)) + (yy - c[1]) * np.float32(np.sin(a))) / np.float32(lado) + U(r, -.5, .5); im = im * (1 - U(r, .15, .6) / (1 + np.exp(np.clip(-s * U(r, 3, 30), -30, 30))))[..., None]
    if r.random() < .35:  # dedos que sujetan la carta por un borde
        piel = np.array([U(r, 120, 245), 0, 0]); piel[1] = piel[0] * U(r, .62, .82); piel[2] = piel[1] * U(r, .65, .92)
        for _ in range(r.randrange(1, 4)):
            i = r.randrange(4); t = U(r, .05, .95); p = np.array(esq[i]) * (1 - t) + np.array(esq[(i + 1) % 4]) * t; v = p - c; v = v / (np.hypot(*v) + 1e-6); z = p - v * lado * U(r, -.02, .14); g = np.zeros((H, W), np.float32)
            cv2.line(g, tuple(int(q) for q in z), tuple(int(q) for q in z + v * lado * 1.2), 1, max(2, int(lado * U(r, .14, .26)))); g = cv2.GaussianBlur(g, (0, 0), max(.6, lado * .008))[..., None]; im = im * (1 - g) + piel * U(r, .7, 1.1) * g
    return im

def camara(im, r, perfil):
    """perfil: movil o webcam"""
    web = perfil == 'webcam'; H, W = im.shape[:2]; e = W / 640
    im = im * np.array([U(r, .78, 1.2), U(r, .9, 1.1), U(r, .75, 1.22)]) * U(r, .45 if web else .6, 1.2) + U(r, -12, 28)
    s = U(r, .5, 2.6) if web else abs(r.gauss(.3, .5)); s *= max(.6, e)
    if s > .3: im = cv2.GaussianBlur(im, (0, 0), s)
    if r.random() < .25:
        n = max(2, int(U(r, 2, 9) * e)); K = np.zeros((n, n), np.float32); K[n // 2] = 1 / n; A = cv2.getRotationMatrix2D(((n - 1) / 2, (n - 1) / 2), U(r, 0, 180), 1); K = cv2.warpAffine(K, A, (n, n)); im = cv2.filter2D(im, -1, K / max(K.sum(), 1e-3))
    g = U(r, .75, 1.35); im = 255 * (np.clip(im, 0, 255) / 255) ** g
    if r.random() < .4: im = im + (im - cv2.GaussianBlur(im, (0, 0), 1.5)) * U(r, .2, 1.5)
    if r.random() < .5: G = im.mean(2, keepdims=True); im = G + (im - G) * U(r, .5, 1.4)
    a, b = r.randrange(200), r.randrange(200); t = np.tile(RUIDO, (H // 700 + 1, W // 700 + 1, 1)) if max(H, W) > 700 else RUIDO; im = im + t[a:a + H, b:b + W] * U(r, 1, 14 if web else 7)
    im = np.clip(im, 0, 255).astype(np.uint8)
    if r.random() < .8: im = cv2.imdecode(cv2.imencode('.jpg', im[:, :, ::-1], [1, r.randrange(28 if web else 55, 95)])[1], 1)[:, :, ::-1]
    return im

def esquinas(r, W, H, ancho, giro=None, persp=1.):
    """cuadrilátero con perspectiva de una carta de `ancho` píxeles; giro en grados"""
    w, h = ancho, ancho * 1.397; g = np.radians(giro if giro is not None else r.gauss(0, 7)); rx, ry = r.gauss(0, 11) * persp, r.gauss(0, 13) * persp; rx, ry = np.radians(np.clip(rx, -38, 38)), np.radians(np.clip(ry, -38, 38)); f = 3.2 * h; o = []
    for x, y in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        X, Y = x * np.cos(g) - y * np.sin(g), x * np.sin(g) + y * np.cos(g); z = X * np.sin(ry) + Y * np.sin(rx); X, Y = X * np.cos(ry), Y * np.cos(rx); q = f / (f + z); o.append([X * q, Y * q])
    o = np.array(o); m, M = o.min(0), o.max(0); s = .07 * ancho if r.random() < .3 else 0; hu = lambda t, a, b: (r.uniform(-a - s, t - b + s) if t - b + s > -a - s else (t - a - b) / 2)  # a veces se sale un poco
    return o + [hu(W, m[0], M[0]), hu(H, m[1], M[1])]

def escena(r, cartas, i, W=320, H=320, ancho=None, perfil='webcam', giro=None):
    """una imagen WxH con la carta i. -> imagen uint8, esquinas (arriba-izquierda de la carta primero)"""
    ancho = ancho or W * U(r, .2, .66); esq = esquinas(r, W, H, ancho, giro); im = fondo(r, W, H, cartas); _, b, m = pone(im, cartas[i], esq, r)
    if r.random() < .5:  # sombra de la carta sobre la mesa
        s = cv2.GaussianBlur(np.roll(m, (int(ancho * U(r, -.04, .08)), int(ancho * U(r, -.06, .06))), (0, 1)), (0, 0), min(9, ancho * U(r, .01, .06) + .5)); im = im * (1 - s[..., None] * U(r, .2, .7))
    lado = esq.mean(0); ej = (esq[1] - esq[0], esq[3] - esq[0])
    if r.random() < .12:  # álbum: las vecinas, alineadas
        for a_, b_ in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, 1), (1, -1), (-1, 1)):
            e_ = esq + ej[0] * a_ * U(r, 1.05, 1.12) + ej[1] * b_ * U(r, 1.04, 1.1); _, c_, n_ = pone(im, cartas[r.randrange(len(cartas))], e_, r); im = im * (1 - n_[..., None]) + c_ * n_[..., None]
    if r.random() < .22:  # la mano que la sujeta por detrás
        piel = np.array([U(r, 130, 245), 0, 0]); piel[1] = piel[0] * U(r, .62, .82); piel[2] = piel[1] * U(r, .65, .92); g_ = np.zeros((H, W), np.float32); u_, v_ = ej[0] / ancho, ej[1] / np.hypot(*ej[1]); z_ = r.choice([-1, 1])
        cv2.ellipse(g_, tuple(int(t) for t in lado + v_ * ancho * U(r, .5, 1) + u_ * ancho * z_ * U(r, 0, .35)), (int(ancho * U(r, .4, .7)), int(ancho * U(r, .55, 1))), U(r, -40, 40), 0, 360, 1, -1)
        for k_ in range(r.randrange(2, 5)): p_ = lado + u_ * ancho * z_ * U(r, .1, .3) + v_ * ancho * (k_ * .26 - .35); cv2.line(g_, tuple(int(t) for t in p_), tuple(int(t) for t in p_ + u_ * ancho * z_ * U(r, .38, .75) + v_ * ancho * U(r, -.12, .12)), 1, max(2, int(ancho * U(r, .15, .22))))
        g_ = cv2.GaussianBlur(g_, (0, 0), max(.7, ancho * .012))[..., None]; som = cv2.resize(RUIDO[:5, :5, :1], (W, H), interpolation=cv2.INTER_CUBIC).reshape(H, W, 1) * 14; im = im * (1 - g_) + (piel * U(r, .6, 1.05) + som) * g_
    if r.random() < .3:  # funda: asoma un borde transparente
        f = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3)), iterations=max(1, int(ancho * U(r, .01, .035)))), (0, 0), .6); im = im * (1 - f[..., None] * .3) + f[..., None] * U(r, 20, 75); b = b * U(r, .8, 1) + U(r, 0, 28)
    if r.random() < .18:  # funda rígida: un marco de plástico más grande que la carta, con los cantos brillantes
        g = esq.mean(0) + (esq - esq.mean(0)) * [[U(r, 1.08, 1.22)] * 2] + [0, U(r, -.04, .04) * ancho]; f = np.zeros((H, W), np.float32); cv2.fillPoly(f, [np.int32(g)], 1); im = im * (1 - f[..., None] * .22) + f[..., None] * U(r, 15, 60); l = np.zeros((H, W), np.float32); cv2.polylines(l, [np.int32(g)], True, 1, max(1, int(ancho * .012)), cv2.LINE_AA); im = im + l[..., None] * U(r, -60, 150)
    if r.random() < .22:  # carta brillante: destellos de color
        q = cv2.resize(RUIDO[r.randrange(300):, r.randrange(300):][:r.randrange(6, 40), :r.randrange(6, 40)], (W, H), interpolation=r.choice([cv2.INTER_NEAREST, cv2.INTER_CUBIC])); b = b + np.clip(q - U(r, .2, 1.3), 0, 2) * U(r, 30, 130)
    im = im * (1 - m[..., None]) + b * m[..., None]; return camara(luces(im, esq, m, r, W, H), r, perfil), esq
