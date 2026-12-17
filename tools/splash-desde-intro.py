# Convierte la intro "Novenas con Cloudio" (archivo HTML autónomo) en el splash de entrada de la página.
# Uso: python tools/splash-desde-intro.py   (desde la carpeta CloudioNovena)
#
# Lee splash/novenas-cloudio-intro.html y escribe:
#   splash/splash.js   la escena y la música de la intro + el control del splash (carga, Comenzar, Saltar)
#   splash/splash.css  estilos del splash
#   index.html         reemplaza el bloque entre los comentarios SPLASH-INICIO y SPLASH-FIN
# A todos los id de la intro se les pone el prefijo "ni-" para que no choquen con los de la página.
import os, re

BASE = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SRC = os.path.join(BASE, 'splash', 'novenas-cloudio-intro.html')
P = 'ni-'

html = open(SRC, encoding='utf-8').read()


def one(pattern, text, flags=re.S):
    m = re.findall(pattern, text, flags)
    assert len(m) == 1, f'se esperaba una coincidencia de {pattern!r}, hay {len(m)}'
    return m[0]


def rep(text, old, new):
    assert text.count(old) == 1, f'se esperaba una vez: {old[:60]!r}'
    return text.replace(old, new)


# ---------- SVG de la escena ----------
svg = one(r'(<svg id="stage".*?</svg>)', html)
svg = re.sub(r'id="([^"]+)"', lambda m: f'id="{P}{m.group(1)}"', svg)
svg = svg.replace('url(#', f'url(#{P}')
svg = svg.replace('role="img" aria-label="Animación Novenas con Cloudio"', 'aria-hidden="true"')

# ---------- Script: escena y música, sin el reproductor ----------
script = one(r'<script>(.*?)</script>', html)
script = script.split('/* ===== Reproductor ===== */')[0]
# El contenedor stageWrap no se usa en el splash
script = rep(script, "document.getElementById('stageWrap').style", "document.getElementById('stageWrap')?.style")
script = re.sub(r'/\* ===== Ajustes ===== \*/\s*const CONFIG=\{.*?\};\n', '', script, flags=re.S)
script = re.sub(r"getElementById\('([^']+)'\)", lambda m: f"getElementById('{P}{m.group(1)}')", script)
script = script.replace('url(#', f'url(#{P}')
script = rep(script, "id:'cp'+i", f"id:'{P}cp'+i")
script = rep(script, "id:'title'", f"id:'{P}title'")
# render(t, bgT): las nubes del fondo y la nieve siguen su propio reloj (se mueven mientras carga)
script = rep(script, 'function render(t){', 'function render(t,bgT=t){')
script = rep(script, 'b[0]*W+b[3]*t)', 'b[0]*W+b[3]*bgT)')
script = rep(script, 'f.y*span+f.v*t)', 'f.y*span+f.v*bgT)')
script = rep(script, 'Math.sin(t*f.f+f.p)', 'Math.sin(bgT*f.f+f.p)')
script = rep(script, "'opacity',clamp(t/0.6)*0.9)", "'opacity',clamp(bgT/0.6)*0.9)")
dur = float(one(r'const DUR=([\d.]+)', script))

CONTROL = r'''
/* ===== Splash ===== */
volume=CONFIG.volumen;
const root=document.getElementById('cloudio-splash');
const $=id=>document.getElementById(id);
const ui=$('cs-ui'),fill=$('cs-fill'),statusText=$('cs-statusText'),cta=$('cs-cta'),skipBtn=$('cs-skip');
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let state='loading',progress=0,raf=0,P=null,t0=0,useAudio=false,clock0=performance.now()/1000,bg0=0,done=false;
cta.setAttribute('aria-label',CONFIG.textoBoton);

/* Pantalla de inicio: una sola nube grande en el centro (el caramelo de play va encima) */
const stageSvg=$('ni-stage');
const startG=el('g',{id:'ni-start'},stageSvg);
const startCloud=cloud(startG,'gc');
function placeStartCloud(){
  const vb=stageSvg.viewBox.baseVal;                          // cambia con el formato (horizontal, cuadrado, vertical)
  const k=Math.max(innerWidth/vb.width,innerHeight/vb.height); // el SVG se recorta (slice)
  const visW=innerWidth/k;
  const sc=Math.min(CONFIG.nubeEscala,visW*0.86/236);
  startCloud.setAttribute('transform',`translate(${vb.x+vb.width/2} ${vb.y+vb.height/2}) scale(${sc.toFixed(3)})`);
}

function pickFormat(){
  if(CONFIG.formato!=='auto')return CONFIG.formato;
  const r=innerWidth/Math.max(1,innerHeight);
  return r>1.3?'horizontal':r<0.8?'vertical':'cuadrado';
}
let curFmt='';
function fit(){const f=pickFormat();if(f===curFmt)return;curFmt=f;applyFormat(f)}
function bgClock(){return performance.now()/1000-clock0+0.6}

/* Carga: cielo con nubes y nieve, sin la intro todavía */
function loadingFrame(){
  render(0,reduce?0.6:bgClock());
  if(state==='loading'||state==='ready')raf=requestAnimationFrame(loadingFrame);
}
function setProgress(p){
  progress=Math.max(progress,Math.min(1,Math.max(0,+p||0)));
  fill.style.strokeDashoffset=(100-progress*100).toFixed(1);   // anillo alrededor del caramelo
  if(state==='loading')statusText.textContent=`${CONFIG.textoCargando} ${Math.round(progress*100)} %`;
}
function ready(){
  if(state!=='loading')return;state='ready';setProgress(1);
  ui.classList.remove('cs-loading');ui.classList.add('cs-ready');statusText.textContent=CONFIG.textoListo;
  cta.disabled=false;
}

/* Intro completa con su música */
function now(){return useAudio?A.ctx.currentTime-P.t0:performance.now()/1000-t0}
function start(){
  if(state!=='ready')return;state='intro';
  const ctx=ensureAudio();useAudio=!!ctx&&volume>0;
  if(ctx&&ctx.state==='suspended')ctx.resume();
  if(useAudio){P=newBus(ctx.currentTime+0.06);musicaNavidad(P)}else t0=performance.now()/1000+0.06;
  bg0=bgClock();
  ui.classList.add('cs-go');startG.classList.add('cs-go');skipBtn.hidden=false;
  setTimeout(()=>{ui.hidden=true},450);
  cancelAnimationFrame(raf);raf=requestAnimationFrame(introFrame);
}
function introFrame(){
  if(state!=='intro')return;
  const t=Math.max(0,now());
  render(reduce?DUR:Math.min(t,DUR),bg0+t);
  if(t>=CONFIG.salidaEn){finish();return}
  raf=requestAnimationFrame(introFrame);
}
function finish(){
  if(done)return;done=true;state='done';cancelAnimationFrame(raf);
  root.classList.add('cs-out');skipBtn.hidden=true;
  // el final de la música sigue sonando mientras aparece la casa
  setTimeout(()=>{root.setAttribute('aria-hidden','true');window.dispatchEvent(new CustomEvent('cloudio:splash-fin',{detail:{audioContext:A.ctx}}))},700);
}
function skip(){if(state!=='intro')return;if(P){P.stop();P=null}useAudio=false;render(DUR,bg0+DUR);finish()}
function reset(){
  if(P){P.stop();P=null}cancelAnimationFrame(raf);
  done=false;state='loading';progress=0;clock0=performance.now()/1000;
  root.classList.remove('cs-out');root.removeAttribute('aria-hidden');
  ui.hidden=false;ui.classList.add('cs-loading');ui.classList.remove('cs-ready','cs-go');startG.classList.remove('cs-go');cta.disabled=true;skipBtn.hidden=true;
  setProgress(0);raf=requestAnimationFrame(loadingFrame);
}
cta.addEventListener('click',start);
skipBtn.addEventListener('click',skip);
addEventListener('resize',()=>{fit();placeStartCloud();if(state==='done')render(DUR)});
window.CloudioSplash={enabled:true,setProgress,ready,skip,reset,get done(){return done},get audioContext(){return A.ctx}};
fit();placeStartCloud();setProgress(0);raf=requestAnimationFrame(loadingFrame);
try{document.fonts&&document.fonts.ready.then(()=>{titleHalf=0})}catch(e){}
})();
'''

HEAD = f'''/*
  Splash de entrada de CloudioNovena: la intro "Novenas con Cloudio" ({dur:g} s, música en vivo con Web Audio).
  ARCHIVO GENERADO por tools/splash-desde-intro.py a partir de splash/novenas-cloudio-intro.html:
  para cambiar la intro edita ese HTML y vuelve a correr el script.
  Se enciende o apaga con MOSTRAR_SPLASH al principio de index.html.
  main.js lo alimenta con la carga real del modelo: CloudioSplash.setProgress(0..1) y .ready(),
  y arranca la experiencia al recibir el evento 'cloudio:splash-fin'.
*/
(()=>{{
/* Splash apagado: se quita antes de pintarse y queda un CloudioSplash que no hace nada */
if(typeof MOSTRAR_SPLASH!=='undefined'&&!MOSTRAR_SPLASH){{
  document.getElementById('cloudio-splash')?.remove();
  const noop=()=>{{}};
  window.CloudioSplash={{enabled:false,setProgress:noop,ready:noop,skip:noop,reset:noop,audioContext:null}};
  return;
}}
/* ===== Ajustes ===== */
const CONFIG={{
  formato:'auto',            // 'auto' · 'horizontal' · 'cuadrado' · 'vertical'
  volumen:0.8,               // 0 a 1
  textoBoton:'Comenzar',     // lo lee el lector de pantalla en el botón de play
  textoCargando:'Preparando a Cloudio…',
  textoListo:'Cloudio está listo',
  nubeEscala:2.3,            // tamaño de la nube de la pantalla de inicio (va centrada)
  salidaEn:{dur - 0.6:g}              // segundo de la intro en que el splash se desvanece
}};
'''

with open(os.path.join(BASE, 'splash', 'splash.js'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(HEAD + script.strip('\n') + '\n' + CONTROL)

# ---------- CSS ----------
scene_css = one(r'/\* Escena \*/(.*?)</style>', html).strip()
scene_css = scene_css.replace('#title{', f'#{P}title{{')
scene_css = re.sub(r'(^|\s)\.(bgc|gc|puff)\b', r'\1#cloudio-splash .\2', scene_css)
CSS = '''/* Splash de entrada. GENERADO por tools/splash-desde-intro.py */
#cloudio-splash{
  --cs-ink:#0f2a52; --cs-muted:#4f6a8f; --cs-line:rgba(15,42,82,.14);
  --cs-red:#d8323b; --cs-red2:#b81f29; --cs-panel:rgba(255,255,255,.82);
  position:fixed;inset:0;z-index:2147483000;background:#cfe6fb;color:var(--cs-ink);
  font-family:"Poppins",system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden;
  transition:opacity .7s ease, visibility 0s linear .7s;
}
#cloudio-splash.cs-out{opacity:0;visibility:hidden;pointer-events:none}
#cloudio-splash [hidden]{display:none!important}
#ni-stage{position:absolute;inset:0;display:block;width:100%;height:100%;transition:transform .9s cubic-bezier(.5,0,.2,1)}
#cloudio-splash.cs-out #ni-stage{transform:scale(1.08)}
''' + scene_css + '''

/* Inicio: la nube (en el SVG, #ni-start) con un caramelo de menta que es el botón de play */
#ni-start{transition:opacity .45s ease}
#ni-start.cs-go{opacity:0}
.cs-ui{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;transition:opacity .4s ease,transform .4s ease}
.cs-ui.cs-go{opacity:0;transform:scale(.85)}
.cs-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.cs-play{--d:clamp(104px,15vmin,140px);position:relative;width:var(--d);height:var(--d);margin-top:calc(var(--d)*.1);padding:0;border:0;border-radius:50%;
  background:none;cursor:pointer;pointer-events:auto;filter:drop-shadow(0 10px 16px rgba(150,20,30,.35));transition:transform .2s ease}
.cs-play:disabled{cursor:progress}
.cs-ready .cs-play{animation:cs-latido 1.6s ease-in-out infinite}
.cs-ready .cs-play:hover{animation:none;transform:scale(1.08)}
.cs-play:focus-visible,.cs-skip:focus-visible{outline:3px solid #1b55a3;outline-offset:6px}
@keyframes cs-latido{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
/* envoltorio del caramelo (los dos lazos de plástico a los lados) */
.cs-play::before,.cs-play::after{content:"";position:absolute;top:50%;width:46%;height:56%;translate:0 -50%;z-index:-1;
  background:linear-gradient(0deg,rgba(255,255,255,.35),rgba(255,255,255,0) 50%,rgba(255,255,255,.35)),repeating-linear-gradient(0deg,#e3262f 0 5px,#fff 5px 10px)}
.cs-play::before{right:84%;clip-path:polygon(0 0,100% 38%,100% 62%,0 100%,14% 50%)}
.cs-play::after{left:84%;clip-path:polygon(100% 0,0 38%,0 62%,100% 100%,86% 50%)}
.cs-candy{position:absolute;inset:7%;border-radius:50%;
  background:radial-gradient(circle at 34% 28%,rgba(255,255,255,.85) 0 8%,rgba(255,255,255,0) 30%),
    repeating-conic-gradient(from 8deg,#e3262f 0 18deg,#ffffff 18deg 36deg);
  box-shadow:0 0 0 4px #fff,inset 0 -8px 14px rgba(120,0,15,.28),inset 0 6px 10px rgba(255,255,255,.5);animation:cs-girar 14s linear infinite}
.cs-loading .cs-candy{animation-duration:3s}
@keyframes cs-girar{to{transform:rotate(360deg)}}
.cs-candy-centro{position:absolute;inset:31%;border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff,#f1f1f1);
  display:grid;place-items:center;box-shadow:0 2px 8px rgba(110,0,10,.3)}
.cs-candy-centro svg{width:52%;height:52%;margin-left:10%;fill:#d61f2b;transition:opacity .3s ease,transform .3s ease}
.cs-loading .cs-candy-centro svg{opacity:0;transform:scale(.5)}
.cs-anillo{position:absolute;inset:-9%;width:118%;height:118%;rotate:-90deg;transition:opacity .4s ease}
.cs-anillo circle{fill:none;stroke-width:4;stroke-linecap:round}
.cs-anillo .fondo{stroke:rgba(255,255,255,.75)}
.cs-anillo .lleno{stroke:#e3262f;stroke-dasharray:100;stroke-dashoffset:100;transition:stroke-dashoffset .25s ease}
.cs-ready .cs-anillo{opacity:0}
.cs-skip{position:absolute;top:max(18px,env(safe-area-inset-top,0px));right:max(18px,env(safe-area-inset-right,0px));appearance:none;font:inherit;font-size:13px;font-weight:500;
  color:var(--cs-ink);background:var(--cs-panel);border:1px solid var(--cs-line);border-radius:999px;height:34px;padding:0 14px;cursor:pointer;backdrop-filter:blur(6px);
  animation:cs-in .4s ease .6s both}
.cs-skip:hover{background:#fff}
@keyframes cs-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.cs-skip,.cs-candy,.cs-ready .cs-play{animation:none}#ni-stage{transition:none}}
'''
with open(os.path.join(BASE, 'splash', 'splash.css'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(CSS)

# ---------- index.html ----------
BLOCK = f'''<!-- SPLASH-INICIO: generado por tools/splash-desde-intro.py. Se enciende o apaga con MOSTRAR_SPLASH en el <head> -->
  <div id="cloudio-splash" role="dialog" aria-label="Cargando Cloudio">
    {svg}
    <button class="cs-skip" id="cs-skip" type="button" hidden>Saltar intro</button>
    <div class="cs-ui cs-loading" id="cs-ui">
      <button class="cs-play" id="cs-cta" type="button" aria-label="Comenzar" disabled>
        <svg class="cs-anillo" viewBox="0 0 100 100" aria-hidden="true"><circle class="fondo" cx="50" cy="50" r="47"/><circle class="lleno" id="cs-fill" cx="50" cy="50" r="47" pathLength="100"/></svg>
        <span class="cs-candy"></span>
        <span class="cs-candy-centro"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.6Q4 2.3 4 2.9V13.1Q4 13.7 4.5 13.4L13 8.5Q13.6 8 13 7.5Z"/></svg></span>
      </button>
      <span class="cs-sr" id="cs-statusText" aria-live="polite">Preparando a Cloudio… 0 %</span>
    </div>
  </div>
  <script src="splash/splash.js"></script>
  <!-- SPLASH-FIN -->'''
idx_path = os.path.join(BASE, 'index.html')
idx = open(idx_path, encoding='utf-8').read()
if '<!-- SPLASH-INICIO' in idx:
    idx = re.sub(r'<!-- SPLASH-INICIO.*?<!-- SPLASH-FIN -->', lambda m: BLOCK, idx, flags=re.S)
else:
    idx = re.sub(r'<!-- Splash de entrada \(splash/\).*?<script src="splash/splash\.js"></script>', lambda m: BLOCK, idx, flags=re.S, count=1)
FONT = '<link href="https://fonts.googleapis.com/css2?family=Didact+Gothic&display=swap" rel="stylesheet" />'
if 'Didact+Gothic' not in idx:
    idx = rep(idx, '<link rel="stylesheet" href="splash/splash.css" />', '<link rel="stylesheet" href="splash/splash.css" />\n  ' + FONT)
assert '<!-- SPLASH-INICIO' in idx, 'no se encontró dónde poner el splash en index.html'
with open(idx_path, 'w', encoding='utf-8', newline='\n') as f:
    f.write(idx)
print('Splash generado desde', SRC)
