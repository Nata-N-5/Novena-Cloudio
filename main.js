import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';
// Sin agente: Cloudio canta un gozo con dos audios locales (cancion.js) en un entorno navideño (navidad.js)
import { preload, sing, stop, isSinging, isPlaying, getViseme, getVolume, setVolume, tiempoCancion } from './cancion.js';
import { createNavidad } from './navidad.js';
import { createRevista } from './revista.js';

const MODEL_URL = 'modelos final/CloudioLipsync.glb'; // solo Idle, Drinking y Happy Idle (tools/animaciones-novena.mjs)
const MUG_HAND = 'mixamorigLeftHand'; // en Drinking bebe con la mano izquierda
const MORPHS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'O'];
const MOUTH_SMOOTHING = 0.055; // s que tarda la boca en recorrer ~63 % del camino hacia la forma nueva

// Ajustes visuales
const ENV_INTENSITY = 0.4;
const BLOOM = { strength: 0.15, radius: 0.4, threshold: 0.9 };

// --- Escena ---
// En pantallas muy densas (celulares, portátiles con zoom) no se dibuja a más de PIXELES_MAX por punto:
// a simple vista casi no se nota y es la mitad (o menos) de trabajo para la tarjeta gráfica.
// El antialias lo hace el render target del composer (samples), el canvas no lo necesita.
const PIXELES_MAX = 1.5;
let pixelesCalidad = PIXELES_MAX; // la baja el modo automático para equipos lentos (más abajo, CALIDAD)
const pixelRatio = () => Math.min(window.devicePixelRatio, pixelesCalidad);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(pixelRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

function makeRadialTexture(size, stops) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const half = size / 2;
  const grad = g.createRadialGradient(half, half * 0.8, 0, half, half, half * 1.2);
  for (const [offset, color] of stops) grad.addColorStop(offset, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const scene = new THREE.Scene();
// Fondo: gradiente radial oscuro, un poco más claro detrás del personaje
scene.background = makeRadialTexture(512, [
  [0, '#262c3d'],
  [0.55, '#12151e'],
  [1, '#06070a'],
]);

// Environment map para reflejos suaves en los materiales PBR
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = ENV_INTENSITY;

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.01, 1000);

// Iluminación de tres puntos (direccionales: solo importa la dirección hacia el origen)
const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.2); // cálida, arriba a la derecha
keyLight.position.set(2, 2.5, 3);
const fillLight = new THREE.DirectionalLight(0xc9d6ff, 0.6); // fría y suave, desde la izquierda
fillLight.position.set(-3, 0.5, 2);
const rimLight = new THREE.DirectionalLight(0xffffff, 3); // detrás, para el contorno
rimLight.position.set(-0.5, 2, -3);
scene.add(keyLight, fillLight, rimLight);

// Sombra suave: plano con gradiente radial debajo del personaje
const shadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    map: makeRadialTexture(256, [
      [0, 'rgba(0,0,0,0.6)'],
      [0.35, 'rgba(0,0,0,0.3)'],
      [0.8, 'rgba(0,0,0,0)'],
    ]),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
);
shadow.rotation.x = -Math.PI / 2;
shadow.visible = false;
scene.add(shadow);

// Postprocesado: render con MSAA -> bloom sutil -> tone mapping y sRGB (OutputPass)
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 })
);
composer.setPixelRatio(pixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  BLOOM.strength, BLOOM.radius, BLOOM.threshold
);
// El brillo es un difuminado: calcularlo a media resolución se ve igual y cuesta la cuarta parte
const BLOOM_ESCALA = 0.5;
const bloomSetSize = bloomPass.setSize.bind(bloomPass);
bloomPass.setSize = (w, h) => bloomSetSize(Math.max(1, Math.round(w * BLOOM_ESCALA)), Math.max(1, Math.round(h * BLOOM_ESCALA)));
composer.addPass(bloomPass);
// Viñeta suave: bordes un poco más oscuros, como una foto
const vignettePass = new ShaderPass(VignetteShader);
vignettePass.uniforms.offset.value = 0.95;
vignettePass.uniforms.darkness.value = 1.15;
composer.addPass(vignettePass);
composer.addPass(new OutputPass());

// --- Entorno navideño (navidad.js): se crea cuando carga Cloudio, porque se mide con su altura ---
let navidad = null;
bloomPass.strength = 0.22; // un poco más de brillo para las luces de la casa
bloomPass.threshold = 0.85;

// --- Rotación con el mouse ---
// Arrastrar gira el modelo (no la cámara); doble click lo vuelve de frente
const ROTATE_SPEED = 0.01;
const ROTATE_DAMPING = 0.12;
const MAX_PITCH = 0.4;

const pivot = new THREE.Group();
scene.add(pivot);

const rotTarget = { x: 0, y: 0 };
const pivotRot = { x: 0, y: 0 }; // giro con arrastre ya suavizado

let dragFrom = null;
const canvas = renderer.domElement;

// Acercar la cámara a Cloudio: pellizco con dos dedos (celular) o rueda del mouse; doble toque vuelve
// max: cuánto se puede acercar (× el encuadre normal; igual nunca se mete dentro de Cloudio, ver limiteAcercar)
// suavizado: s que tarda en recorrer ~63 % del camino · dobleToque: ms máximos entre los dos toques
const ACERCAR = { max: 5, suavizado: 0.09, dobleToque: 320 };
let acercarObjetivo = 1, acercar = 1;
const punteros = new Map(); // dedos (o mouse) sobre la escena
let pellizco = null;
const distanciaDedos = () => {
  const [a, b] = punteros.values();
  return Math.hypot(a.x - b.x, a.y - b.y) || 1;
};
const setAcercar = (z) => (acercarObjetivo = THREE.MathUtils.clamp(z, 1, limiteAcercar()));
// Doble toque (en el celular no siempre llega dblclick): si está acercado se aleja; si no, pone a Cloudio de frente
let ultimoToque = null, dobleToqueEn = 0;
function dobleToque(e) {
  // el celular a veces manda además su propio dblclick: no contarlo dos veces
  if (e?.type === 'dblclick' && performance.now() - dobleToqueEn < 600) return;
  dobleToqueEn = performance.now();
  if (acercarObjetivo > 1) setAcercar(1);
  else rotTarget.x = rotTarget.y = 0;
}

let downAt = null;
canvas.addEventListener('pointerdown', (e) => {
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (punteros.size >= 2) {
    // segundo dedo: deja de girar y empieza el pellizco
    pellizco = { d: distanciaDedos(), z: acercarObjetivo };
    dragFrom = downAt = null;
    return;
  }
  dragFrom = { x: e.clientX, y: e.clientY };
  downAt = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (punteros.has(e.pointerId)) punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pellizco) {
    if (punteros.size >= 2) setAcercar(pellizco.z * (distanciaDedos() / pellizco.d));
    return;
  }
  if (!dragFrom) {
    const over = pickBook(e);
    navidad?.setBookHover(over);
    canvas.style.cursor = over ? 'pointer' : 'grab';
    return;
  }
  rotTarget.y += (e.clientX - dragFrom.x) * ROTATE_SPEED;
  rotTarget.x = THREE.MathUtils.clamp(rotTarget.x + (e.clientY - dragFrom.y) * ROTATE_SPEED, -MAX_PITCH, MAX_PITCH);
  dragFrom = { x: e.clientX, y: e.clientY };
});
function endDrag(e) {
  punteros.delete(e?.pointerId);
  if (punteros.size < 2) pellizco = null;
  dragFrom = null;
  canvas.style.cursor = 'grab';
}
canvas.addEventListener('pointerup', (e) => {
  // Un clic (sin arrastrar) sobre el librito abre la novena
  const toque = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6;
  if (toque && pickBook(e)) revista.open();
  else if (toque && e.pointerType !== 'mouse') {
    const ahora = performance.now();
    if (ultimoToque && ahora - ultimoToque.t < ACERCAR.dobleToque && Math.hypot(e.clientX - ultimoToque.x, e.clientY - ultimoToque.y) < 40) {
      dobleToque();
      ultimoToque = null;
    } else ultimoToque = { t: ahora, x: e.clientX, y: e.clientY };
  }
  downAt = null;
  endDrag(e);
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  setAcercar(acercarObjetivo * Math.exp(-e.deltaY * 0.0015));
}, { passive: false });
canvas.addEventListener('pointercancel', endDrag);
const raycaster = new THREE.Raycaster();
function pickBook(e) {
  if (!navidad?.book) return false;
  const r = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObject(navidad.book, false).length > 0;
}

canvas.addEventListener('dblclick', dobleToque); // con el mouse (los toques ya se contaron en pointerup)

// --- Morph targets ---
// Cada entrada: { mesh, indices: { A: idx, O: idx, ... } }
const morphMeshes = [];
// Valor actual suavizado de cada morph target
const current = Object.fromEntries(MORPHS.map((m) => [m, 0]));

function findMorphIndex(dict, name) {
  if (name in dict) return dict[name];
  const lower = name.toLowerCase();
  const match = Object.keys(dict).find((k) => k.toLowerCase() === lower);
  return match !== undefined ? dict[match] : undefined;
}

function applyMorphs(weights) {
  for (const { mesh, indices } of morphMeshes) {
    for (const m of MORPHS) {
      const i = indices[m];
      if (i !== undefined) mesh.morphTargetInfluences[i] = weights[m];
    }
  }
}

// --- Lipsync: forma de boca que suena ahora (cancion.js) -> morph target ---
function targetWeights() {
  const target = Object.fromEntries(MORPHS.map((m) => [m, 0]));
  const cue = getViseme();
  if (cue) target[cue.value] = cue.weight;
  return target;
}

// --- Botón "Cantar gozo" ---
const singBtn = document.getElementById('sing');
const statusEl = document.getElementById('agent-status');
const STATUS_LABELS = {
  loading: 'Cargando a Cloudio…',
  modelError: 'No se pudo cargar a Cloudio',
  audioError: 'No se pudo cargar el audio del gozo',
  ready: 'Listo para cantar',
  starting: 'Preparando el gozo…',
  singing: 'Cloudio está cantando',
  music: 'Cloudio está cantando',
};
let modelLoaded = false;
let modelError = false;
let audioError = false;
let starting = false;
let shownStatus = null;

function updateStatusUi() {
  let state = 'ready';
  if (modelError) state = 'modelError';
  else if (!modelLoaded) state = 'loading';
  else if (starting) state = 'starting';
  else if (isSinging()) state = 'singing';
  else if (isPlaying()) state = 'music';
  else if (audioError) state = 'audioError';
  if (state === shownStatus) return;
  shownStatus = state;
  statusEl.dataset.state = {
    loading: 'connecting', starting: 'connecting', modelError: 'error', audioError: 'error',
    ready: 'connected', singing: 'speaking', music: 'speaking',
  }[state];
  statusEl.querySelector('.label').textContent = STATUS_LABELS[state];
  const active = state === 'singing' || state === 'music';
  singBtn.classList.toggle('active', active);
  singBtn.querySelector('.label').textContent = active ? 'Detener' : 'Cantar gozo';
}

// Los audios se descargan desde ya; suenan al primer click
preload().catch((err) => {
  console.error('No se pudieron cargar los audios:', err);
  audioError = true;
});

// Cloudio canta el gozo; listo() se llama cuando termina (LIBRO_DESPUES s después del baile) o si lo detienen
const LIBRO_DESPUES = 0; // s extra entre el fin del baile (y de la música) y abrir la novena
async function cantarGozo(listo, { soloSiTermina = false } = {}) {
  if (isPlaying()) stop();
  starting = true;
  singBtn.disabled = true;
  try {
    yaBailo = false;
    await sing({ onEnd: (fin) => {
      // terminó la música (o la cortaron con Detener): deja de bailar y, un momento después, la novena sigue
      returnToIdle();
      if (fin?.detenido) return soloSiTermina ? undefined : listo?.();
      setTimeout(() => {
        if (soloSiTermina && isPlaying()) return; // ya empezó a cantar otra vez: no abre el libro encima
        listo?.();
      }, LIBRO_DESPUES * 1000);
    } });
    audioError = false;
    playSinging(); // Happy Idle en bucle mientras dura el gozo (si estaba bebiendo, deja la taza)
  } catch (err) {
    console.error('No se pudo cantar:', err);
    audioError = true;
    listo?.();
  } finally {
    starting = false;
    singBtn.disabled = !modelLoaded;
  }
}

singBtn.addEventListener('click', () => {
  if (isPlaying()) stop();
  else cantarGozo(() => revista.open(), { soloSiTermina: true }); // al terminar salta al libro (si no lo detienen)
});

// --- Novena: librito junto a Cloudio y botón del panel; en los gozos Cloudio canta entre estrofa y estrofa ---
// Música de fondo: suena todo el rato; más bajita mientras se lee la novena y se apaga mientras
// Cloudio canta (el gozo trae su propia música). Sigue el volumen de la rueda de configuración.
const MUSICA_FONDO = {
  url: 'Assets/audio/musica-fondo.mp3',
  volumen: 0.35, // con el librito cerrado
  leyendo: 0.12, // con el librito abierto
  fundido: 1.5, // s para pasar de un volumen al otro
};
const musica = new Audio(MUSICA_FONDO.url);
musica.loop = true;
musica.volume = 0;
let leyendo = false, musicaLista = false;
function arrancarMusica() {
  if (musicaLista) return;
  musica.play().then(() => (musicaLista = true)).catch(() => {
    // el navegador no deja sonar nada hasta que la persona toque la página
    window.addEventListener('pointerdown', arrancarMusica, { once: true });
  });
}
function updateMusica(dt) {
  if (!musicaLista) return;
  const goal = isPlaying() ? 0 : (leyendo ? MUSICA_FONDO.leyendo : MUSICA_FONDO.volumen) * getVolume();
  const step = (dt / MUSICA_FONDO.fundido) * MUSICA_FONDO.volumen;
  const v = musica.volume;
  if (v !== goal) musica.volume = goal > v ? Math.min(goal, v + step) : Math.max(goal, v - step);
}

const revista = createRevista({ cantar: (listo) => cantarGozo(listo), onOpenChange: (abierta) => (leyendo = abierta) });
document.getElementById('novena').addEventListener('click', () => revista.open());

// --- Rueda de configuración (arriba a la derecha): volumen de la voz de Cloudio ---
const settingsBtn = document.getElementById('settings-btn');
const settingsMenu = document.getElementById('settings-menu');
const volRange = document.getElementById('vol-range');
const volValue = document.getElementById('vol-value');
const volMute = document.getElementById('vol-mute');
let volBeforeMute = getVolume() || 1; // a cuánto vuelve al quitar el silencio

function showVolume() {
  const pct = Math.round(getVolume() * 100);
  volRange.value = pct;
  volValue.textContent = `${pct} %`;
  volMute.dataset.level = pct === 0 ? '0' : pct < 50 ? '1' : '2';
  const label = pct === 0 ? 'Quitar silencio' : 'Silenciar';
  volMute.title = label;
  volMute.setAttribute('aria-label', label);
}

volRange.addEventListener('input', () => {
  setVolume(volRange.value / 100);
  if (getVolume() > 0) volBeforeMute = getVolume();
  showVolume();
});

volMute.addEventListener('click', () => {
  setVolume(getVolume() > 0 ? 0 : volBeforeMute);
  showVolume();
});

function setSettingsOpen(open) {
  settingsMenu.hidden = !open;
  settingsBtn.setAttribute('aria-expanded', String(open));
}
settingsBtn.addEventListener('click', () => setSettingsOpen(settingsMenu.hidden));
// Se cierra al tocar fuera o con Escape
document.addEventListener('pointerdown', (e) => {
  if (!settingsMenu.hidden && !e.target.closest('#settings')) setSettingsOpen(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !settingsMenu.hidden) {
    setSettingsOpen(false);
    settingsBtn.focus();
  }
});
showVolume();

// --- Splash de entrada (splash/, se enciende o apaga con MOSTRAR_SPLASH en index.html) ---
// Mientras se ve, Cloudio no arranca animaciones solo y las teclas no hacen nada (el splash usa las suyas).
let splashOpen = CloudioSplash.enabled;
window.addEventListener('cloudio:splash-fin', () => (splashOpen = false));

function splashShowing() {
  return splashOpen;
}

// Ejecuta fn cuando el splash ya terminó (o enseguida si está apagado)
function whenSplashDone(fn) {
  if (!splashOpen) fn();
  else window.addEventListener('cloudio:splash-fin', fn, { once: true });
}
whenSplashDone(arrancarMusica); // la música de fondo arranca al cerrar el splash

// Las teclas de atajo no cuentan mientras se escribe en un campo
function typingInField(e) {
  return e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]');
}

document.addEventListener('keydown', (e) => {
  if (splashShowing() || typingInField(e) || e.repeat) return;
  const key = e.key.toLowerCase();
  if (key === '0') returnToIdle();
  else if (key === 'h') legendEl.hidden = !legendEl.hidden;
  else if (key === 'g' && !singBtn.disabled) singBtn.click(); // G: cantar gozo / detener
  else {
    const gesture = gestures.find((g) => g.key === key);
    if (gesture) playGesture(gesture);
  }
});

// --- Animaciones del cuerpo ---
// Idle en bucle; cada gesto se reproduce una vez y vuelve a Idle con un fundido.
// Teclas: 0 = Idle, luego 1-9 y Q, W, E... en el orden en que vienen en el GLB. H oculta la leyenda.
const GESTURE_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'];
const FADE = 0.35;

// Comportamiento automático (nombres de las animaciones del GLB):
// quieto en Idle, cada tanto bebe chocolate caliente, y mientras canta el gozo hace Happy Idle en bucle.
const BEHAVIOR = {
  sing: 'Happy Idle',
  drink: 'Drinking',
  idleDelay: 6, // segundos en Idle antes de tomar otro sorbo de chocolate
  bailes: ['Rumba', 'Salsa', 'Northern Soul Spin'], // al terminar de cantar baila uno al azar
};

// El sorbo de chocolate: Drinking solo hasta que la taza llega a la boca y regresa por el mismo camino
// (lo que sigue en la animación echaba la cabeza para atrás). La vuelta es suave, sin pausa: desde
// "giro" segundos antes de la boca va frenando, toca la boca y acelera de regreso (una onda seno:
// llega con la misma velocidad con que se va).
const SORBO = {
  hasta: 3.4, // s de Drinking en que la taza está en la boca
  giro: 0.6, // s de animación en que va frenando antes de la boca (más = se queda más rato tomando)
};
let sorboFase = -1; // -1: subiendo normal; 0..PI: en la vuelta
function updateSorbo(dt) {
  const drink = findGesture(BEHAVIOR.drink)?.action;
  if (!drink || currentAction !== drink) {
    sorboFase = -1;
    return;
  }
  const t1 = SORBO.hasta - SORBO.giro;
  if (sorboFase < 0) {
    if (drink.timeScale > 0 && drink.time >= t1) {
      sorboFase = 0;
      drink.timeScale = 0; // desde aquí se maneja el tiempo a mano
    } else return;
  }
  if (sorboFase >= 0 && drink.timeScale === 0) {
    sorboFase = Math.min(Math.PI, sorboFase + dt / SORBO.giro); // misma velocidad al entrar y al salir
    drink.time = t1 + SORBO.giro * Math.sin(sorboFase);
    if (sorboFase >= Math.PI) {
      drink.time = t1;
      drink.timeScale = -1; // sigue bajando a velocidad normal; al llegar a 0 termina y vuelve al Idle
    }
  }
}

// Baile al terminar de cantar: empieza cuando se acaba la voz y se repite mientras la música sigue
// sonando; cuando se acaba la música vuelve al Idle. Uno de los bailes al azar (distinto al anterior).
let yaBailo = false, ultimoBaile = null;
function bailar() {
  const opciones = BEHAVIOR.bailes.map(findGesture).filter(Boolean);
  if (!opciones.length) return;
  const otras = opciones.filter((g) => g !== ultimoBaile);
  const baile = (otras.length ? otras : opciones)[Math.floor(Math.random() * (otras.length || opciones.length))];
  ultimoBaile = baile;
  playGesture(baile, true);
}

let idleTime = 0;

let mixer = null;
let idleAction = null;
let currentAction = null;
const gestures = []; // { key, name, action, el }
const clock = new THREE.Clock();
const legendEl = document.getElementById('legend');

function playGesture(gesture, loop = false) {
  const from = currentAction;
  const action = gesture.action;
  currentAction = action;
  action.reset();
  action.timeScale = 1;
  if (loop) action.setLoop(THREE.LoopRepeat, Infinity);
  else action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  if (from !== action) action.crossFadeFrom(from, FADE, false);
  updateLegend();
}

function returnToIdle() {
  if (!idleAction || currentAction === idleAction) return;
  idleAction.enabled = true;
  idleAction.crossFadeFrom(currentAction, FADE, false);
  currentAction = idleAction;
  updateLegend();
}

function nameOf(action) {
  return gestures.find((g) => g.action === action)?.name;
}

function findGesture(name) {
  return gestures.find((g) => g.name === name);
}

// Happy Idle en bucle mientras canta (no la reinicia si ya está sonando)
function playSinging() {
  const happy = findGesture(BEHAVIOR.sing);
  if (happy && currentAction !== happy.action) playGesture(happy, true);
}

function isDrinking() {
  return currentAction !== null && currentAction === findGesture(BEHAVIOR.drink)?.action;
}

function onActionFinished(e) {
  if (e.action !== currentAction) return;
  if (isPlaying()) playSinging();
  else returnToIdle();
}

// Cada frame: cantando -> Happy Idle; quieto en Idle durante idleDelay -> un sorbo de chocolate
// Giro a mitad del gozo: en el silencio después de "ven a nuestras almas" hace la vuelta de uno de
// los bailes (solo ese pedazo de la animación) y sigue con el Happy Idle.
const GIRO = {
  en: 13.75, // s de la voz en que empieza (el silencio va de 13.95 a 14.9 s)
  baile: 'Northern Soul Spin', // al principio da tres vueltas seguidas
  desde: 0, // s del baile donde empiezan las vueltas
  hasta: 1.8, // s del baile donde terminan, otra vez de frente
  velocidad: 1.5, // más rápido que el baile para que quepa en el silencio (1,2 s)
};
let giro = null; // 'hecho' cuando ya giró en esta canción; la acción mientras gira
function updateGiro() {
  const t = tiempoCancion();
  if (t === null || t < GIRO.en - 1) { // otra canción (o ninguna): se puede volver a girar
    if (giro && giro !== 'hecho' && currentAction === giro) playSinging();
    giro = null;
    return;
  }
  if (giro === null && t >= GIRO.en && t < GIRO.en + 0.5 && isSinging()) {
    const g = findGesture(GIRO.baile);
    if (!g) return;
    playGesture(g);
    g.action.time = GIRO.desde;
    g.action.timeScale = GIRO.velocidad;
    giro = g.action;
  } else if (giro && giro !== 'hecho' && (currentAction !== giro || giro.time >= GIRO.hasta)) {
    const seguia = currentAction === giro;
    giro = 'hecho';
    if (seguia) {
      if (isSinging()) playSinging();
      else returnToIdle();
    }
  }
}

function updateBehavior(dt) {
  if (splashShowing() || !idleAction) {
    idleTime = 0;
    return;
  }
  if (isSinging()) {
    idleTime = 0;
    yaBailo = false;
    updateGiro();
    if (!giro || giro === 'hecho') playSinging();
    return;
  }
  if (isPlaying() && !yaBailo) { // terminó la voz y la música sigue: a bailar
    yaBailo = true;
    idleTime = 0;
    bailar();
    return;
  }
  if (currentAction !== idleAction || isPlaying()) {
    idleTime = 0;
    return;
  }
  idleTime += dt;
  if (idleTime >= BEHAVIOR.idleDelay) {
    idleTime = 0;
    const drink = findGesture(BEHAVIOR.drink);
    if (drink) playGesture(drink);
  }
}

// Leyenda temporal en pantalla: tecla -> animación (click también la reproduce)
function buildLegend() {
  const rows = [{ key: '0', name: 'Idle', action: idleAction, play: returnToIdle }, ...gestures];
  for (const row of rows) {
    const li = document.createElement('li');
    const kbd = document.createElement('kbd');
    kbd.textContent = row.key.toUpperCase();
    li.append(kbd, ` ${row.name}`);
    li.addEventListener('click', () => (row.play ? row.play() : playGesture(row)));
    row.el = li;
    legendEl.querySelector('ul').append(li);
  }
  legendEl.legendRows = rows; // empieza oculta: la tecla H la muestra
  updateLegend();
}

function updateLegend() {
  for (const row of legendEl.legendRows ?? []) row.el.classList.toggle('active', row.action === currentAction);
}


// La textura de Cloudio está hecha de muchos pedacitos pegados. Cuando se ve pequeño, las versiones
// reducidas de la textura (mipmaps) mezclan cada pedazo con sus vecinos y salen rayas claras en la
// ropa, las gafas y las cejas. Se limita cuánto se puede reducir: 1.5 niveles quita las rayas sin que
// la tela se vea con ruido.
const MAX_LOD_TEXTURA = 1.5;
function limitarMipmaps(model) {
  const gl = renderer.getContext();
  const vistas = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    for (const mat of [].concat(o.material)) {
      const tex = mat.map;
      if (!tex || vistas.has(tex)) continue;
      vistas.add(tex);
      renderer.initTexture(tex); // la sube a la GPU ya, para poder ajustar su parámetro
      renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tex).__webglTexture);
      gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, MAX_LOD_TEXTURA);
    }
  });
}

// El cuello es una malla aparte con otro material (más claro y brillante) y pegada casi solo al
// torso: al mover la cabeza se abría una rendija entre los dos. Aquí toma el material de la cabeza y
// su parte de arriba pasa a seguir al cuello y a la cabeza (de a poco, para que no se note el cambio).
const CUELLO = {
  material: /^MaterialNeck/, // material del cuello
  piel: 'PielCabeza', // material de la cabeza que toma el cuello
  // alturas de la malla (en reposo): desde la primera empieza a seguir al hueso Neck, desde la segunda
  // ya va con Neck, y de la segunda a la tercera pasa a la cabeza
  alturas: [1.22, 1.28, 1.345],
};
function unirCuello(model) {
  let neck = null, piel = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (CUELLO.material.test(o.material.name)) neck = o;
    if (o.material.name === CUELLO.piel) piel = o.material;
  });
  if (!neck?.isSkinnedMesh) return;
  if (piel) neck.material = piel;
  const bones = neck.skeleton.bones;
  const iNeck = bones.findIndex((b) => b.name === 'mixamorigNeck');
  const iHead = bones.findIndex((b) => b.name === 'mixamorigHead');
  if (iNeck < 0 || iHead < 0) return;
  const [y0, y1, y2] = CUELLO.alturas;
  const pos = neck.geometry.attributes.position, si = neck.geometry.attributes.skinIndex, sw = neck.geometry.attributes.skinWeight;
  for (let v = 0; v < pos.count; v++) {
    const y = pos.getY(v);
    const toNeck = THREE.MathUtils.smoothstep(y, y0, y1); // cuánto deja de seguir al torso
    if (toNeck <= 0) continue;
    const toHead = THREE.MathUtils.smoothstep(y, y1, y2);
    const w = new Map();
    for (let k = 0; k < 4; k++) {
      const wk = sw.getComponent(v, k) * (1 - toNeck);
      if (wk > 0) w.set(si.getComponent(v, k), (w.get(si.getComponent(v, k)) ?? 0) + wk);
    }
    w.set(iNeck, (w.get(iNeck) ?? 0) + toNeck * (1 - toHead));
    w.set(iHead, (w.get(iHead) ?? 0) + toNeck * toHead);
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((acc, [, x]) => acc + x, 0);
    for (let k = 0; k < 4; k++) {
      si.setComponent(v, k, top[k]?.[0] ?? 0);
      sw.setComponent(v, k, top[k] ? top[k][1] / sum : 0);
    }
  }
  si.needsUpdate = sw.needsUpdate = true;
}

// Al cantar (Happy Idle) Cloudio daba saltitos en puntitas. La cadera y las piernas se quedan como
// en el Idle (quietas, bien apoyadas) y solo se mueve de la cintura para arriba.
const PIES_QUIETOS = {
  clips: ['Happy Idle'],
  huesos: ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'],
};
function piernasQuietas(clips, idleClip) {
  const nombres = new Set(PIES_QUIETOS.huesos.map((h) => 'mixamorig' + h));
  for (const clip of clips) {
    if (!PIES_QUIETOS.clips.includes(clip.name)) continue;
    clip.tracks = clip.tracks.map((track) => {
      if (!nombres.has(track.name.split('.')[0])) return track;
      const idle = idleClip.tracks.find((t) => t.name === track.name);
      if (!idle) return track;
      const n = idle.getValueSize();
      // una sola llave: la pose del Idle al empezar
      return new track.constructor(track.name, [0], Array.from(idle.values.slice(0, n)));
    });
    clip.resetDuration();
  }
}

// Pies en la nieve: en algunas animaciones (Happy Idle, Drinking) los pies bajan más que en el Idle y
// se enterraban. Cada frame, si algún hueso del pie queda más abajo que en reposo, Cloudio sube justo eso.
const PIES = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftToe_End', 'RightToe_End'];
let pies = null;
function prepararPies(model) {
  const v = new THREE.Vector3();
  pies = { model, baseY: model.position.y, huesos: [], ref: [], v };
  model.updateMatrixWorld(true);
  for (const n of PIES) {
    const b = model.getObjectByName('mixamorig' + n);
    if (!b) continue;
    pies.huesos.push(b);
    pies.ref.push(pivot.worldToLocal(b.getWorldPosition(v)).y - model.position.y);
  }
}
function pisarSuelo() {
  if (!pies) return;
  const { model, huesos, ref, v } = pies;
  model.position.y = pies.baseY;
  model.updateMatrixWorld(true);
  let lift = 0;
  for (let i = 0; i < huesos.length; i++) lift = Math.max(lift, ref[i] - (pivot.worldToLocal(huesos[i].getWorldPosition(v)).y - pies.baseY));
  model.position.y = pies.baseY + lift;
}

// --- Carga del modelo ---
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(
  MODEL_URL,
  (gltf) => {
    const model = gltf.scene;
    limitarMipmaps(model);

    // Animación del cuerpo (esqueleto); la boca sigue con los morph targets
    if (gltf.animations.length) {
      mixer = new THREE.AnimationMixer(model);
      const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle') ?? gltf.animations[0];
      piernasQuietas(gltf.animations, idleClip);
      idleAction = mixer.clipAction(idleClip).play();
      currentAction = idleAction;
      for (const clip of gltf.animations) {
        if (clip === idleClip || gestures.length >= GESTURE_KEYS.length) continue;
        gestures.push({ key: GESTURE_KEYS[gestures.length], name: clip.name, action: mixer.clipAction(clip) });
      }
      mixer.addEventListener('finished', onActionFinished);
      mixer.update(0);
      buildLegend();
      console.log('Animaciones:', gltf.animations.map((c) => c.name));
    }

    unirCuello(model);

    // Centrar el modelo en el origen (con la pose del primer frame, no la de bind)
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);
    pivot.add(model);

    // Piso justo en la suela de los zapatos (se hunden un poquito en la nieve para que se vea apoyado)
    shadow.position.y = -size.y / 2 + size.y * PISO_HUNDIDO;
    shadow.scale.set(size.x * 1.3, Math.max(size.z, size.x * 0.5) * 1.6, 1);
    shadow.visible = true;

    const modelBox = box.clone().translate(center.clone().negate()); // en coordenadas del pivot
    prepararPies(model);

    charSize = size;
    camera.far = size.y * 400; // el piso de nieve llega muy lejos
    camera.updateProjectionMatrix();
    frameCamera();

    // Casa, piso de nieve, nieve cayendo y gorrito (el gorrito se pega al hueso de la cabeza)
    navidad = createNavidad({
      scene,
      renderer,
      bloomPass,
      pivot,
      model,
      modelBox,
      floorY: shadow.position.y,
      cameraZ: camera.position.z,
      camera,
      headBone: model.getObjectByName('mixamorigHead'),
      handBone: model.getObjectByName(MUG_HAND),
      isDrinking,
      // Pone a Cloudio un instante en la pose de una animación (Drinking por defecto) con un mixer aparte
      samplePose: (time, fn, clipName = BEHAVIOR.drink) => {
        const clip = THREE.AnimationClip.findByName(gltf.animations, clipName);
        if (!clip) return;
        const temp = new THREE.AnimationMixer(model);
        const action = temp.clipAction(clip);
        action.play();
        temp.setTime(time);
        pivot.updateMatrixWorld(true);
        fn();
        action.stop();
        temp.uncacheRoot(model);
        mixer.update(0); // vuelve a la pose del mixer principal
        pivot.updateMatrixWorld(true);
      },
      lights: { key: keyLight, fill: fillLight, rim: rimLight },
    });
    navidad.ready.then(frameCamera); // ya se sabe dónde está el techo de la casa

    model.traverse((obj) => {
      if (!obj.isMesh || !obj.morphTargetDictionary) return;
      console.log(`morphTargetDictionary de "${obj.name}":`, obj.morphTargetDictionary);

      const indices = {};
      for (const m of MORPHS) indices[m] = findMorphIndex(obj.morphTargetDictionary, m);
      morphMeshes.push({ mesh: obj, indices });

      const missing = MORPHS.filter((m) => indices[m] === undefined);
      if (missing.length) console.warn(`"${obj.name}" no tiene morph targets:`, missing.join(', '));
    });

    if (!morphMeshes.length) console.warn('El modelo no tiene meshes con morph targets.');

    singBtn.disabled = false;
    modelLoaded = true;

    // Arranca con una animación de ambiente al azar (si hay splash, cuando se cierre, para que se vea)
    if (mixer) whenSplashDone(() => {
      const drink = findGesture(BEHAVIOR.drink);
      if (drink && !isPlaying()) playGesture(drink);
    });
    CloudioSplash.ready();
  },
  // Progreso real de la descarga del modelo en la barra del splash
  (xhr) => {
    if (xhr.total) CloudioSplash.setProgress((xhr.loaded / xhr.total) * 0.95);
  },
  (err) => {
    console.error('Error cargando el modelo:', err);
    modelError = true;
    CloudioSplash.ready(); // que se pueda entrar igual y ver el error en el estado
  }
);

// --- Loop ---
// Calidad automática: si el equipo no alcanza CALIDAD.minFps (mediana de los últimos segundos),
// baja la calidad un escalón; nunca la vuelve a subir para que no esté saltando.
// Para forzarla: ?calidad=alta (nunca baja) o ?calidad=baja (empieza en el último escalón).
const CALIDAD = {
  minFps: 35,
  ventana: 4, // s que mide antes de decidir
  espera: 3, // s después de cargar (y de cada cambio) sin medir, mientras se acomoda
  escalones: [
    { pixeles: 1, sombra: 1024 }, // 1: menos píxeles y sombra más chica
    { pixeles: 0.75, sombra: 1024, sinBrillo: true }, // 2: aún menos píxeles y sin brillo de luces
  ],
};
const calidadUrl = new URLSearchParams(location.search).get('calidad');
let calidad = 0, calidadEspera = CALIDAD.espera;
const calidadFrames = [];
function aplicarCalidad(n) {
  calidad = n;
  const e = CALIDAD.escalones[n - 1];
  if (!e) return;
  pixelesCalidad = e.pixeles;
  renderer.setPixelRatio(pixelRatio());
  composer.setPixelRatio(pixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  scene.traverse((o) => {
    if (o.isLight && o.castShadow && o.shadow.mapSize.x > e.sombra) {
      o.shadow.mapSize.set(e.sombra, e.sombra);
      o.shadow.map?.dispose();
      o.shadow.map = null;
    }
  });
  bloomPass.enabled = !e.sinBrillo;
  console.info(`Calidad automática: escalón ${n} de ${CALIDAD.escalones.length}`);
}
if (calidadUrl === 'baja') aplicarCalidad(CALIDAD.escalones.length);
function updateCalidad(dt) {
  if (calidadUrl === 'alta' || calidad >= CALIDAD.escalones.length || !modelLoaded) return;
  if (document.hidden || dt > 0.25 || splashShowing()) { // pestaña oculta o pausa: no cuenta
    calidadFrames.length = 0;
    return;
  }
  if ((calidadEspera -= dt) > 0) return;
  calidadFrames.push(dt);
  let total = 0;
  for (const f of calidadFrames) total += f;
  if (total < CALIDAD.ventana) return;
  const orden = [...calidadFrames].sort((a, b) => a - b);
  const fps = 1 / orden[Math.floor(orden.length / 2)];
  calidadFrames.length = 0;
  if (fps < CALIDAD.minFps) {
    aplicarCalidad(calidad + 1);
    calidadEspera = CALIDAD.espera;
  }
}

function animate() {
  requestAnimationFrame(animate);

  // Primero la animación del cuerpo, después los morphs de la boca encima
  const dt = clock.getDelta();
  updateCalidad(dt);
  updateBehavior(dt);
  updateSorbo(dt);
  updateStatusUi();
  mixer?.update(dt);
  pisarSuelo();
  updateMusica(dt);

  const target = targetWeights();
  const mouthStep = 1 - Math.exp(-dt / MOUTH_SMOOTHING);
  for (const m of MORPHS) current[m] += (target[m] - current[m]) * mouthStep;
  applyMorphs(current);

  pivotRot.x += (rotTarget.x - pivotRot.x) * ROTATE_DAMPING;
  pivotRot.y += (rotTarget.y - pivotRot.y) * ROTATE_DAMPING;
  pivot.rotation.x = pivotRot.x;
  pivot.rotation.y = pivotRot.y;

  updateAcercar(dt);

  pivot.updateMatrixWorld(true);
  navidad?.update(dt, clock.elapsedTime);

  composer.render();
}
requestAnimationFrame(animate);

// Cámara fija de frente que encuadra a Cloudio (con su sombra) en el espacio libre encima del panel.
// Se baja la cámara sin inclinarla para subir al personaje en pantalla.
const FRAME_FILL = 0.64; // fracción del alto libre que ocupa el personaje (menos que en CLOUDIOLIPSYNC para que se vea la casa)
const FRAME_ANCHO = 2.6; // ancho visible mínimo × ancho de Cloudio (en el celular deja lugar al libro a su lado)
const PISO_HUNDIDO = 0.006; // cuánto se hunden los zapatos en la nieve × alto de Cloudio
const FEET_MARGIN = 0.06; // espacio entre los pies de Cloudio y el panel × alto de la pantalla
const CAMARA_MIN = 0.22; // lo más baja que puede ponerse la cámara para ver el techo, sobre los pies × alto de Cloudio
const TECHO_MARGEN = 0.035; // la punta del techo de la casa queda a la vista, a esto del borde de arriba × alto de la pantalla
let charSize = null;

// La cámara se acerca en línea recta hacia la cara de Cloudio: la cara queda en el mismo lugar de la pantalla y crece
const camBase = new THREE.Vector3();
const camFoco = new THREE.Vector3();
function frameCamera() {
  if (!charSize) return;
  encuadrar();
  camBase.copy(camera.position);
  camFoco.set(0, charSize.y * 0.22, 0);
  acercarObjetivo = Math.min(acercarObjetivo, limiteAcercar());
  aplicarAcercar();
}
// Lo más cerca que puede llegar la cámara a la cara sin atravesar a Cloudio (ni la visera del gorro)
function limiteAcercar() {
  if (!charSize) return 1;
  const minimo = charSize.z * 0.5 + charSize.y * 0.12;
  return THREE.MathUtils.clamp(camBase.distanceTo(camFoco) / minimo, 1, ACERCAR.max);
}
function aplicarAcercar() {
  camera.position.copy(camBase).sub(camFoco).divideScalar(acercar).add(camFoco);
}
function updateAcercar(dt) {
  if (!charSize || acercarObjetivo === acercar) return;
  acercar += (acercarObjetivo - acercar) * (1 - Math.exp(-dt / ACERCAR.suavizado));
  if (Math.abs(acercarObjetivo - acercar) < 1e-3) acercar = acercarObjetivo;
  aplicarAcercar();
}

function encuadrar() {
  const panel = document.getElementById('panel');
  const freeTop = panel.getBoundingClientRect().top - 12; // px libres desde arriba hasta el panel
  const free = THREE.MathUtils.clamp(freeTop / window.innerHeight, 0.4, 1);

  // Alto visible para que el personaje (+ un poco de sombra) ocupe FRAME_FILL del espacio libre
  const subjectH = charSize.y * 1.06;
  const viewH = Math.max(subjectH / (FRAME_FILL * free), (charSize.x * FRAME_ANCHO) / camera.aspect);
  const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

  // Los pies quedan cerca del panel (no al centro del espacio libre) para que arriba se vea la casa.
  // La cámara no se inclina: sube o baja para que el piso de Cloudio caiga en esa altura de pantalla.
  const feetY = -charSize.y * 0.52;
  const feetScreen = THREE.MathUtils.clamp((freeTop - FEET_MARGIN * window.innerHeight) / window.innerHeight, 0.5, 0.95);
  const camY = feetY + (2 * feetScreen - 1) * (viewH / 2);
  camera.position.set(0, camY, dist + charSize.z / 2);
  camera.lookAt(0, camY, 0);

  // Si el techo de la casa no se ve: la cámara mira un poco hacia arriba y baja lo justo para que los pies
  // sigan en el mismo lugar (Cloudio no se achica). Si ni así cabe, se aleja un poco.
  const roof = navidad?.houseTop?.();
  if (!roof) return;
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const feetNdc = 1 - 2 * feetScreen, topNdc = 1 - 2 * TECHO_MARGEN;
  const roofNdc = (y, z, pitch) => Math.tan(Math.atan2(roof.y - y, z - roof.z) - pitch) / t;
  const pitchFor = (y, z) => Math.atan2(feetY - y, z) - Math.atan(feetNdc * t); // pitch que deja los pies en su lugar
  let z = camera.position.z;
  if (roofNdc(camY, z, 0) <= topNdc) return; // ya se ve
  const lowest = feetY + charSize.y * CAMARA_MIN; // la cámara no baja de aquí
  for (let k = 0; k < 30 && roofNdc(lowest, z, pitchFor(lowest, z)) > topNdc; k++) z *= 1.03;
  let lo = lowest, hi = camY;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (roofNdc(mid, z, pitchFor(mid, z)) > topNdc) hi = mid;
    else lo = mid;
  }
  camera.position.set(0, lo, z);
  camera.rotation.set(pitchFor(lo, z), 0, 0);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  frameCamera();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});
