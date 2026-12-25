"""Pasa el banco de escenas por el código de la app, en Chrome sin ventana.  python entrena/banco_mide.py banco version_js pesos salida.json [antes] [sin]
antes: como hacía la primera versión, con el marco bien puesto.  sin: quita de las conocidas la carta que toca, para ver qué hace con una que no conoce"""
import json, os, sys
from playwright.sync_api import sync_playwright
b, js, pesos, sal = sys.argv[1:5]; antes, sin = 'antes' in sys.argv, 'sin' in sys.argv; B = json.load(open(f'{b}/banco.json')); C = [[c['id'], c['set'], c['num'], n, c['img'][0][2] > c['img'][0][3]] for S in [{x['code']: x['n'] for x in json.load(open('data/app/sets.json', encoding='utf8'))}] for c in json.load(open('data/app/cards.json', encoding='utf8')) for n in [S[c['set']]]]
NUEVO = '''
import * as L from '/js/lector.js'; import {cargar} from '/js/red.js'; import {cargaOjo,estadoDe,reconoce} from '/js/ojo.js'; import {mira} from '/js/mirada.js';
const red=await cargar('/p/lector.bin'), ojo=await cargaOjo({marco:'/p/marco.bin',huella:'/p/huella.bin',huellas:'/p/huellas.bin'}), todas=ojo.conocidas; let idx,por;
window.prepara=(c)=>{idx=L.indice(c);por=new Map(idx.codigos.map((c)=>[c.clave,c]))};
const pide=async({mira:m,giro,intento,px,zona})=>{ if(m){const c=reconoce(m,ojo,{giro,intento});if(!c.orden.length)return {p:c.p};
  return {p:c.p,esq:c.esq,giro:c.giro,huella:c.orden.flatMap((o)=>{const claves=o.clave.split(' '),k=claves.map((x)=>por.get(x)).filter(Boolean);return k.length?[{clave:claves[0],claves,s:o.s,ids:k.flatMap((x)=>x.ids),land:k[0].land}]:[]}),...estadoDe(m,c.esq)}}
  const r=L.leerZona(px,zona,idx,red);for(const o of r.orden)o.sabida=ojo.sabidas.has(o.clave);return r};
window.caso=async(x,sin)=>{ if(sin){const {d,claves,v}=todas,k=claves.map((c,i)=>i).filter((i)=>!x.claves.includes(claves[i].split(' ')[0]));const n=new Float32Array(k.length*d);k.forEach((i,j)=>n.set(v.subarray(i*d,i*d+d),j*d));ojo.conocidas={d,claves:k.map((i)=>claves[i].split(' ').filter((c)=>!x.claves.includes(c)).join(' ')),v:n};ojo.sabidas=new Set(ojo.conocidas.claves.flatMap((c)=>c.split(' ')))}else ojo.conocidas=todas;
 const v=new L.Votos();let s=null,ms=0,u=null,prev={},det=[],n=0;for(const f of x.fr){const im=await img(f.f);const t=performance.now();u=await mira(im,im.width,im.height,pide,prev);ms+=performance.now()-t;n++;if(u.zona)prev.zona=u.zona;{const va=u.huella[0]?.s>.7;prev.giro=va?u.giro:undefined;if(!va)prev.intento=(prev.intento??0)+1}det.push([+(u.p).toFixed(2),u.letra&&+u.letra.toFixed(1),u.borrosa,u.huella[0]&&u.huella[0].clave+' '+u.huella[0].s.toFixed(2)+' '+(u.huella[0].s-(u.huella[1]?.s??0)).toFixed(2),u.orden[0]&&u.orden[0].clave+' '+u.orden[0].lp.toFixed(2)]);s=v.suma(u.orden,u.huella);if(s)break}
 return {segura:s&&s.ids,propuesta:v.propuesta()?.ids??null,candidatas:v.candidatas().flatMap((c)=>c.ids),ms:ms/n,det}};
'''
VIEJO = '''
import * as L from '/js/lector.js'; import {cargar} from '/js/red.js'; const red=await cargar('/p/lector.bin'); let idx; window.prepara=(c)=>{idx=L.indice(c)}; const l=document.createElement('canvas'),g=l.getContext('2d',{willReadFrequently:true});
const A=[[1,0,0],[.95,0,0],[1.05,0,0],[1,0,.02],[1,0,-.02],[1,.02,0],[1,-.02,0]];
window.caso=async(x)=>{const v=new L.Votos();let s=null,ms=0,n=0,det=[];for(const [k,f] of x.fr.entries()){const im=await img(f.f),X=f.q.map((p)=>p[0]),Y=f.q.map((p)=>p[1]),W=(Math.hypot(f.q[1][0]-f.q[0][0],f.q[1][1]-f.q[0][1])+Math.hypot(f.q[2][0]-f.q[3][0],f.q[2][1]-f.q[3][1]))/2,cx=X.reduce((a,b)=>a+b)/4,cy=Y.reduce((a,b)=>a+b)/4,a=A[k%7],w=W*a[0],h=W*1.397*a[0],m={x:cx-w/2+a[1]*W,y:cy-h/2+a[2]*W,w,h},t=performance.now(),nota=new Map();
 for(const z of x.land?['clasicaH','playcaS','playca']:['clasica','go','playca']){const r=L.recuadro(x.land?{x:0,y:0,w:m.h,h:m.w}:{x:0,y:0,w:m.w,h:m.h},z),e=r.cw/r.w;l.width=r.cw;l.height=r.ch;g.imageSmoothingQuality='high';if(x.land)g.setTransform(0,e,-e,0,(m.y+m.h-r.x)*e,(-m.x-r.y)*e);else g.setTransform(e,0,0,e,(-m.x-r.x)*e,(-m.y-r.y)*e);g.drawImage(im,0,0);const {orden}=L.leerZona({d:g.getImageData(0,0,r.cw,r.ch).data,w:r.cw,h:r.ch,alto:r.alto,W:r.W},z,idx,red);for(const c of orden)if((nota.get(c.clave)?.lp??-99)<c.lp)nota.set(c.clave,c)}
 ms+=performance.now()-t;n++;const o=[...nota.values()].sort((a,b)=>b.lp-a.lp).slice(0,8);det.push(o[0]&&o[0].clave+' '+o[0].lp.toFixed(2));s=v.suma(o);if(s)break}return {segura:s&&s.ids,propuesta:null,candidatas:v.candidatas().flatMap((c)=>c.ids),ms:ms/n,det}};
'''
HTML = '<!doctype html><meta charset=utf-8><title>.</title><script type="module">window.img=(u)=>new Promise((r)=>{const i=new Image();i.onload=()=>r(i);i.src="/b/"+u});' + (VIEJO if antes else NUEVO) + 'document.title="listo"</script>'
def sirve(r):
    u = r.request.url.split('localhost:9')[1].split('?')[0]
    if u == '/': return r.fulfill(body=HTML, content_type='text/html')
    p = {'/js/': js, '/p/': pesos, '/b/': b}.get(u[:4] if u[:4] == '/js/' else u[:3]); f = p and p + '/' + u.split('/')[-1]
    if not f or not os.path.exists(f): return r.fulfill(status=404)
    r.fulfill(body=open(f, 'rb').read(), content_type='text/javascript' if f.endswith('.js') else 'image/jpeg' if f.endswith('.jpg') else 'application/octet-stream')
R = []; parte = int(os.environ.get('PARTE', -1)); n = int(os.environ.get('PARTES', 1))
if parte < 0 and n > 1:
    import subprocess; P = [subprocess.Popen([sys.executable, '-X', 'utf8', *sys.argv], env={**os.environ, 'PARTE': str(i)}) for i in range(n)]; [p.wait() for p in P]
    for i in range(n): R += json.load(open(f'{sal}.{i}')); os.unlink(f'{sal}.{i}')
    R.sort(key=lambda x: x['n'])
else:
    with sync_playwright() as p:
        c = p.chromium.launch(channel='chrome'); g = c.new_page(); g.on('pageerror', lambda e: print('E', e)); g.route('**/*', sirve); g.goto('http://localhost:9/'); g.wait_for_function('document.title=="listo"'); g.evaluate('c=>prepara(c)', C)
        for i, x in enumerate(B):
            if parte >= 0 and i % n != parte: continue
            v = g.evaluate('([x,s])=>caso(x,s)', [x, sin]); R.append(dict(n=i, id=x['id'], set=x['set'], perfil=x['perfil'], claves=x['claves'], ancho=x['ancho'], espejo=x['espejo'], **v))
        c.close()
json.dump(R, open(sal if parte < 0 else f'{sal}.{parte}', 'w'))
if parte >= 0: sys.exit()
clave = {c[0]: f'{c[1]}|{c[2]}' for c in C}; bien = lambda ids, x: any(clave[i] in x['claves'] for i in ids or []); fam = lambda s: 'promos GO' if s[:4] in ('IG-P', 'IG-A') else 'GO' if s.startswith('IG') else 'barajas Y y S1' if s[0] in 'Y' or s == 'S1' else 'P y P2' if s in ('P', 'P2') else 'FF (española)' if s == 'FF' else 'originales'
def fila(l): s = [x for x in l if x['segura']]; q = [x for x in l if not x['segura']]; o = [bien(x['propuesta'] or x['candidatas'], x) for x in q]; return [len(l), sum(bien(x['segura'], x) for x in s), sum(o), sum(bool(x['propuesta'] or x['candidatas']) for x in q) - sum(o), sum(not (x['propuesta'] or x['candidatas']) for x in q), sum(not bien(x['segura'], x) for x in s)]
print('perfil / serie'.ljust(28), 'casos', 'segura', 'pregunta y está', 'pregunta y no está', 'no propone', 'SEGURA MAL')
for pf in ('movil', 'webcam720', 'webcam480'):
    l = [x for x in R if x['perfil'] == pf]; print(pf.ljust(28), *(str(v).rjust(6) for v in fila(l)), f"  {sum(x['ms'] for x in l) / max(1, len(l)):.0f} ms por mirada")
    for f in sorted({fam(x['set']) for x in l}): print(('   ' + f).ljust(28), *(str(v).rjust(6) for v in fila([x for x in l if fam(x['set']) == f])))
