// Comprueba la app de verdad en Chrome: node herramientas/verifica.mjs [--cartas 20] [--solo paginas|imagenes|escaner] [--url http://...]
// Arranca su propio servidor con una base de datos temporal, así que no toca la colección ni la app abierta. Sale con 1 si algo falla.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, execFileSync } from 'node:child_process';
const RAIZ = path.join(import.meta.dirname, '..'), arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const N = Number(arg('cartas', 20)), SOLO = arg('solo', ''), espera = (ms) => new Promise((r) => setTimeout(r, ms)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verifica-'));
const LIMITE = 500, fallos = [], mal = (t) => { fallos.push(t); console.log(`  MAL  ${t}`); };
/** Los escaneos no están en git: en otra copia del proyecto se usan los de la principal. */
function escaneos() {
  if (process.env.ESCANEOS) return process.env.ESCANEOS; const mio = path.join(RAIZ, 'data', 'escaneos'); if (fs.existsSync(mio)) return mio;
  try { const g = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: RAIZ, encoding: 'utf8' }).trim(), p = path.join(path.dirname(g), 'data', 'escaneos'); if (fs.existsSync(p)) return p; } catch { /* sin git */ }
  return mio;
}
const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((f) => f && fs.existsSync(f));
if (!CHROME) { console.error('No encuentro Chrome. Pon su ruta en CHROME.'); process.exit(2); }
const hijos = []; const cierra = () => { for (const h of hijos) try { h.kill(); } catch { /* ya cerrado */ } };
let base = arg('url', '');
if (!base) {
  const puerto = 4400 + Math.floor(Math.random() * 400); base = `http://localhost:${puerto}`;
  const s = spawn(process.execPath, ['server.js'], { cwd: RAIZ, env: { ...process.env, PORT: puerto, HOST: 'localhost', DB_PATH: path.join(tmp, 'v.db'), PRECIOS_AUTO: '0', ESCANEOS: escaneos(), BUZON_CAPTURAS: path.join(tmp, 'buzon'), BUZON_LECTURA: path.join(tmp, 'buzon.json') }, stdio: ['ignore', 'ignore', 'inherit'] }); hijos.push(s);
  for (let i = 0; ; i++) { try { if ((await fetch(base)).ok) break; } catch { /* aún no */ } if (i > 100) { console.error('El servidor no arranca'); cierra(); process.exit(2); } await espera(200); }
}
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(tmp, 'chrome')}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' }); hijos.push(ch);
let pto; for (let i = 0; i < 100 && !pto; i++) { try { pto = fs.readFileSync(path.join(tmp, 'chrome', 'DevToolsActivePort'), 'utf8').split('\n'); } catch { await espera(100); } }
const ws = new WebSocket(`ws://127.0.0.1:${pto[0]}${pto[1]}`); await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map(), oyen = new Set(); ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); } else for (const f of oyen) f(m); };
const cdp = (method, params = {}, sessionId) => new Promise((ok, no) => { pend.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const PANTALLA = { movil: { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, ordenador: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false } };
/** Una pestaña limpia, sin nada en caché */
async function abre(pantalla, red) {
  const { browserContextId } = await cdp('Target.createBrowserContext'), { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId }), { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true }), quejas = [];
  const oye = (m) => { if (m.sessionId !== s) return; const p = m.params;
    if (m.method === 'Runtime.exceptionThrown') quejas.push(p.exceptionDetails.exception?.description?.split('\n')[0] ?? p.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') quejas.push(p.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Network.responseReceived' && p.response.status >= 400) quejas.push(`${p.response.status} ${p.response.url}`); }; oyen.add(oye);
  for (const d of ['Page', 'Runtime', 'Network', 'DOM']) await cdp(`${d}.enable`, {}, s); await cdp('Emulation.setDeviceMetricsOverride', PANTALLA[pantalla], s); if (pantalla === 'movil') await cdp('Emulation.setTouchEmulationEnabled', { enabled: true }, s);
  if (red) await cdp('Network.emulateNetworkConditions', { offline: false, latency: 165, downloadThroughput: 9e6 * .9 / 8, uploadThroughput: 1.5e6 * .9 / 8 }, s); // «Fast 4G» de Chrome
  const ev = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const ve = async (p) => { const c = new Promise((r) => { const f = (m) => { if (m.sessionId === s && m.method === 'Page.loadEventFired') { oyen.delete(f); r(); } }; oyen.add(f); }); await cdp('Page.navigate', { url: base + p }, s); await Promise.race([c, espera(30000)]); };
  return { s, ev, ve, quejas, fin: async () => { oyen.delete(oye); await cdp('Target.disposeBrowserContext', { browserContextId }); } };
}
const lee = (f) => JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'app', f), 'utf8')), cartas = lee('cards.json'), indice = lee('escaneos.json');
const conEscaneo = cartas.filter((c) => indice[c.id]?.[0]), reparte = (l, n) => Array.from({ length: Math.min(n, l.length) }, (_, i) => l[Math.floor((i + .5) * l.length / n)]);
const muestra = conEscaneo[Math.floor(conEscaneo.length / 2)] ?? cartas[0], PAGINAS = ['/', '/cartas', '/set/GC', '/set/UTC', '/set/S2', '/set/ELR', '/coleccion', '/perfil', '/carta/GC-055', `/set/${muestra.set}`, `/carta/${muestra.id}`, '/escanear', '/reto', '/colecciones', '/sets', '/set/1-1', '/carta/3-5-37-atari', '/carta/EPS-01-003']; // las cuatro últimas, con imágenes de la wiki
/** Imágenes de carta que caen dentro de la pantalla */
const VISTAS = `[...document.images].filter((i)=>{const r=i.getBoundingClientRect();return r.width>8&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&(i.dataset.src||/\\/img\\/carta\\/|\\/reto\\/foto|wikia/.test(i.currentSrc||i.src))})`;
/** Las que no han llegado, en toda la página. app.js las esconde al darlas por perdidas: hay que contarlas aunque no se vean */
const ROTAS = `[...document.images].filter((i)=>/\\/img\\/carta\\/|\\/reto\\/foto|wikia/.test(i.src)&&(i.hidden||(i.complete&&!i.naturalWidth&&i.getClientRects().length)))`;
/** Completa sin píxeles es que ha fallado y espera otro intento: aún no está quieta */
const quietas = async (t, max = 20000) => { const fin = Date.now() + max; while (Date.now() < fin) { if (await t.ev(`${VISTAS}.every((i)=>!i.dataset.src&&i.complete&&i.naturalWidth)`)) return true; await espera(100); } return false; };
/** El estadio llega después que las cartas. Devuelve su dirección, o nada si solo se ve el degradado */
const estadio = async (t) => { for (let i = 0; i < 80; i++) { const u = await t.ev(`(()=>{const c=document.querySelector('.campo');if(!c)return'sin';const i=c.querySelector('img');return i?.naturalWidth?i.src:''})()`); if (u) return u; await espera(100); } return ''; };
const pct = (l, q) => { const o = [...l].sort((a, b) => a - b); return Math.round(o[Math.min(o.length - 1, Math.ceil(q * o.length) - 1)] ?? 0); };

try {
  if (!SOLO || SOLO === 'paginas') {
    console.log('\nPáginas'); const fotos = path.join(tmp, 'capturas'); fs.mkdirSync(fotos);
    for (const pan of Object.keys(PANTALLA)) for (const p of PAGINAS) {
      const t = await abre(pan); await t.ve(p); const ok = await quietas(t), campo = await estadio(t); await espera(400);
      if (!campo) mal(`${pan} ${p}: no hay estadio de fondo`); else if (campo.includes('/img/campo-')) console.log(`  ojo  ${pan} ${p}: el estadio no ha llegado de la wiki y se ve la copia propia`);
      const otra = await t.ev(`[...document.images].filter((i)=>i.dataset.intento).length`); if (otra) console.log(`  ojo  ${pan} ${p}: ${otra} imágenes de la wiki han fallado al primer intento`);
      const r = await t.ev(`({ancho:document.documentElement.scrollWidth-innerWidth,rotas:${ROTAS}.length,h1:!!document.querySelector('h1')})`), antes = fallos.length, q = `${pan} ${p}`;
      if (!ok) mal(`${q}: hay imágenes que no terminan de cargar`); if (r.ancho > 1) mal(`${q}: se sale ${r.ancho} px por la derecha`); if (r.rotas) mal(`${q}: ${r.rotas} imágenes rotas`); if (!r.h1) mal(`${q}: sin título`); for (const e of new Set(t.quejas)) mal(`${q}: consola: ${e}`);
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' }, t.s); fs.writeFileSync(path.join(fotos, `${pan}${p.replace(/\W+/g, '_')}.png`), data, 'base64'); if (fallos.length === antes) console.log(`  bien ${q}`); await t.fin();
    }
    console.log(`  Capturas para mirar a ojo: ${fotos}`);
  }
  if (!SOLO || SOLO === 'imagenes') {
    console.log(`\nImágenes en móvil, 4G y sin caché (objetivo: cada una en menos de ${LIMITE} ms)`);
    for (const p of PAGINAS.slice(0, 4)) {
      const t = await abre('movil', true); await t.ve(p); await quietas(t);
      const r = await t.ev(`(()=>{const v=new Set(${VISTAS}.map((i)=>i.currentSrc));return performance.getEntriesByType('resource').filter((e)=>v.has(e.name)).map((e)=>({u:e.name,ms:e.duration,fin:e.responseEnd,kb:e.encodedBodySize/1024}))})()`);
      const ms = r.map((x) => x.ms), lentas = ms.filter((x) => x > LIMITE).length; console.log(`  ${lentas ? 'MAL ' : 'bien'} ${p}: ${r.length} a la vista, mediana ${pct(ms, .5)} ms, la más lenta ${pct(ms, 1)} ms, ${lentas} pasan de ${LIMITE}; todas puestas a los ${pct(r.map((x) => x.fin), 1)} ms`);
      if (process.argv.includes('-v')) for (const x of r) console.log(`       ${Math.round(x.ms)} ms, fin ${Math.round(x.fin)}, ${x.kb.toFixed(0)} KB  ${x.u.slice(-70)}`);
      if (!r.length) mal(`${p}: ninguna imagen de carta a la vista`); if (lentas) fallos.push(`${p}: ${lentas} imágenes pasan de ${LIMITE} ms`); await t.fin();
    }
  }
  if (!SOLO || SOLO === 'escaner') {
    console.log(`\nEscáner, subiendo ${N} fotos simuladas a /escanear`); const l = reparte(conEscaneo.filter((c) => !['UTC', 'FI', 'GC', 'S2'].includes(c.set)), N); // las francesas no las lee todavía
    if (!l.length || !fs.existsSync(escaneos())) mal('no hay escaneos con los que probar (data/escaneos)');
    else {
      const t = await abre('movil'), cuenta = { segura: 0, pregunta: 0, equivocada: 0, nada: 0 }; await t.ve('/escanear');
      for (const [k, c] of l.entries()) {
        const [w] = indice[c.id][0], jpg = await t.ev(`(async()=>{
          const i=new Image();i.src='data:image/webp;base64,${fs.readFileSync(path.join(escaneos(), `${c.id}-0-${w}.webp`), 'base64')}';await i.decode();let s=${k + 1}*7919;const z=()=>(s=(s*16807)%2147483647)/2147483647;
          const L=document.createElement('canvas');L.width=1500;L.height=2000;const g=L.getContext('2d'),f=g.createLinearGradient(0,0,1500,2000),b=60+z()*120;f.addColorStop(0,\`rgb(\${b+30},\${b+15},\${b})\`);f.addColorStop(1,\`rgb(\${b-20},\${b-30},\${b-35})\`);g.fillStyle=f;g.fillRect(0,0,1500,2000);
          for(let n=0;n<4000;n++){g.fillStyle=\`rgba(\${z()>.5?255:0},\${z()*200},\${z()*150},.07)\`;g.fillRect(z()*1500,z()*2000,4+z()*30,2+z()*4)}
          const h=i.naturalHeight/i.naturalWidth,W=h<1?1200:1000,a=(z()-.5)*.24;g.save();g.translate(750+(z()-.5)*120,1000+(z()-.5)*160);g.transform(1,(z()-.5)*.06,(z()-.5)*.06,1,0,0);g.rotate(a);g.filter='blur('+(.4+z()*.8)+'px) brightness('+(.8+z()*.35)+')';g.shadowColor='#0008';g.shadowBlur=30;g.imageSmoothingQuality='high';g.drawImage(i,-W/2,-W*h/2,W,W*h);g.restore();
          const r=g.createRadialGradient(400+z()*700,500+z()*900,20,750,1000,900);r.addColorStop(0,'rgba(255,255,255,.16)');r.addColorStop(1,'rgba(0,0,0,.12)');g.fillStyle=r;g.fillRect(0,0,1500,2000);return L.toDataURL('image/jpeg',.85).split(',')[1]})()`);
        const f = path.join(tmp, `foto-${c.id}.jpg`); fs.writeFileSync(f, jpg, 'base64'); await t.ev(`document.querySelector('[data-escaner]').dataset.estado='prueba'`);
        const { root } = await cdp('DOM.getDocument', {}, t.s), { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-escaner] [data-foto]' }, t.s); await cdp('DOM.setFileInputFiles', { files: [f], nodeId }, t.s);
        let r; for (let i = 0; i < 250; i++) { r = await t.ev(`(()=>{const e=document.querySelector('[data-escaner]'),h=e.querySelector('[data-hoja]');return{e:e.dataset.estado,a:h.querySelector('.esc-hallada h2 a')?.getAttribute('href')?.split('/').pop(),o:[...h.querySelectorAll('.esc-op img')].map((i)=>i.src)}})()`); if (['hallada', 'duda', 'ajusta', 'foto'].includes(r.e)) break; await espera(100); }
        const que = r.e === 'hallada' ? (r.a === c.id ? 'segura' : 'equivocada') : r.e === 'duda' && r.o.some((u) => u.includes(`/img/carta/${c.id}-`)) ? 'pregunta' : 'nada'; cuenta[que]++;
        if (que === 'equivocada' || que === 'nada') console.log(`       ${c.id} ${c.name ?? ''}: ${que === 'nada' ? `no la encuentra (${r.e})` : `dice ${r.a}`}  ${f}`);
      }
      console.log(`  ${cuenta.segura} acertadas a la primera, ${cuenta.pregunta} pregunta y la correcta está, ${cuenta.nada} sin encontrar, ${cuenta.equivocada} dadas por buenas siendo otra`);
      if (cuenta.equivocada) mal(`el escáner da por buena una carta que no es (${cuenta.equivocada})`); if (cuenta.segura + cuenta.pregunta < l.length * .9) mal('el escáner encuentra menos del 90 %'); for (const e of new Set(t.quejas)) mal(`escáner: consola: ${e}`); await t.fin();
    }
  }
} catch (e) { mal(`la comprobación se ha roto: ${e.stack}`); }
console.log(fallos.length ? `\n${fallos.length} cosas por arreglar:\n- ${fallos.join('\n- ')}` : '\nTodo bien'); ws.close(); cierra(); process.exit(fallos.length ? 1 : 0);
