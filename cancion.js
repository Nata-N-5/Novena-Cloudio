// Canción de la novena: reemplaza al agente de ElevenLabs de CLOUDIOLIPSYNC.
// Aquí no hay conexión a nada: se reproducen dos mp3 locales (la voz y la música de fondo)
// y la boca se mueve analizando la voz mientras suena.
//
// Lipsync por sonido: sin el texto, la forma de la boca sale del volumen (qué tan abierta)
// y del color del sonido (graves = o/u, medios = a, agudos = e/i, siseo = s).

export const VOZ_URL = 'Assets/navidad/gozo_voz.mp3';
export const MUSICA_URL = 'Assets/navidad/gozo_musica.mp3';

const MUSICA_VOLUMEN = 0.35; // música de fondo respecto a la voz (0 a 1)
const VOZ_RETRASO = 0; // s: cuánto después de la música empieza la voz
const MUSICA_COLA = 3; // s de música que siguen después de la voz (ahí Cloudio baila); al acabar sale la novena
const MUSICA_FUNDIDO = 1.5; // s: al final de esa cola la música se apaga suave
const CAMBIO_MIN = 0.07; // s: una forma de boca dura al menos esto (más alto = boca más tranquila)
const SILENCIO_DB = -52; // por debajo de esto la boca descansa
const RANGO_DB = 30; // dB por encima del silencio en que la boca llega a abrir del todo

let ctx = null;
let master = null;
let analyser = null;
let buffers = null; // Promise<{ voz, musica }>
let playing = null; // { voz, musica, musicGain, endsAt }
let onEnd = () => {};

const VOLUME_KEY = 'cloudio-novena-volumen';
let volume = Math.min(1, Math.max(0, parseFloat(localStorage.getItem(VOLUME_KEY) ?? '1') || 0));

function ensureContext() {
  if (ctx) return;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.35;
}

async function loadBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} respondió ${res.status}`);
  return ctx.decodeAudioData(await res.arrayBuffer());
}

// Descarga y decodifica los audios. Se puede llamar al cargar la página (el AudioContext
// queda suspendido hasta el primer click, pero ya decodifica).
export function preload() {
  ensureContext();
  buffers ??= Promise.all([loadBuffer(VOZ_URL), loadBuffer(MUSICA_URL)])
    .then(([voz, musica]) => {
      console.log(`Audios listos: voz ${voz.duration.toFixed(1)} s, música ${musica.duration.toFixed(1)} s`);
      return { voz, musica };
    })
    .catch((err) => {
      buffers = null; // permitir reintentar
      throw err;
    });
  return buffers;
}

export function getVolume() {
  return volume;
}

export function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  localStorage.setItem(VOLUME_KEY, String(volume));
  if (master) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02);
}

// true mientras suena la voz (para los gestos de habla y la boca)
export function isSinging() {
  return playing !== null && ctx.currentTime < playing.vozEnd;
}

// Segundos desde que empezó la canción (la voz arranca VOZ_RETRASO después); null si no suena nada
export function tiempoCancion() {
  return playing ? ctx.currentTime - playing.t0 - VOZ_RETRASO : null;
}

export function isPlaying() {
  return playing !== null;
}

// Debe llamarse desde un click (el navegador solo deja sonar audio tras un gesto del usuario)
export async function sing({ onEnd: whenDone = () => {} } = {}) {
  stop();
  ensureContext();
  await ctx.resume();
  const { voz, musica } = await preload();
  onEnd = whenDone;

  const t0 = ctx.currentTime + 0.1;

  const musicGain = ctx.createGain();
  musicGain.gain.value = MUSICA_VOLUMEN;
  musicGain.connect(master);
  const musicSrc = ctx.createBufferSource();
  musicSrc.buffer = musica;
  musicSrc.connect(musicGain);
  musicSrc.start(t0);

  const vozSrc = ctx.createBufferSource();
  vozSrc.buffer = voz;
  vozSrc.connect(analyser);
  vozSrc.connect(master);
  vozSrc.start(t0 + VOZ_RETRASO);
  const vozEnd = t0 + VOZ_RETRASO + voz.duration;

  // Al terminar la voz la música sigue un rato (MUSICA_COLA, para el baile) y se apaga suave
  const musicEnd = t0 + musica.duration;
  let end = musicEnd;
  if (musicEnd > vozEnd + MUSICA_COLA) {
    end = vozEnd + MUSICA_COLA;
    musicGain.gain.setValueAtTime(MUSICA_VOLUMEN, end - MUSICA_FUNDIDO);
    musicGain.gain.linearRampToValueAtTime(0, end);
    musicSrc.stop(end + 0.05);
  }

  const current = { vozSrc, musicSrc, musicGain, vozEnd, t0 };
  playing = current;
  const finish = () => {
    if (playing !== current) return;
    playing = null;
    shape = null;
    onEnd();
  };
  // El que termine último avisa
  (end >= vozEnd ? musicSrc : vozSrc).onended = finish;
}

export function stop() {
  if (!playing) return;
  const { vozSrc, musicSrc, musicGain } = playing;
  playing = null;
  shape = null;
  for (const src of [vozSrc, musicSrc]) {
    src.onended = null;
    try { src.stop(); } catch {}
  }
  musicGain.disconnect();
  onEnd({ detenido: true }); // cortado con Detener (no terminó solo)
}

// --- Lipsync por sonido ---
let freq = null;
let wave = null;
let shape = null; // { value, weight, since }

function bandEnergy(fromHz, toHz) {
  const hzPerBin = ctx.sampleRate / analyser.fftSize;
  const a = Math.max(1, Math.floor(fromHz / hzPerBin));
  const b = Math.min(freq.length - 1, Math.ceil(toHz / hzPerBin));
  let sum = 0;
  for (let i = a; i <= b; i++) sum += 10 ** (freq[i] / 10); // dB -> potencia
  return sum / (b - a + 1);
}

// Promedio y desviación que se van ajustando a la voz (≈ últimos 3 s de canto)
const stats = { bright: { mean: null, var: 0.04 }, wide: { mean: null, var: 0.04 } };
const ADAPT = 0.005; // por cuadro, a ~60 fps
function norm(st, x) {
  if (st.mean === null) st.mean = x;
  const d = x - st.mean;
  st.mean += ADAPT * d;
  st.var += ADAPT * (d * d - st.var);
  return d / Math.sqrt(Math.max(st.var, 1e-4));
}

// Elige la forma de boca para el sonido de este instante
function classify() {
  analyser.getFloatTimeDomainData(wave);
  let rms = 0;
  for (let i = 0; i < wave.length; i++) rms += wave[i] * wave[i];
  rms = Math.sqrt(rms / wave.length);
  const db = 20 * Math.log10(rms + 1e-9);
  const open = Math.min(1, Math.max(0, (db - SILENCIO_DB) / RANGO_DB));
  if (open < 0.08) return null;

  analyser.getFloatFrequencyData(freq);
  const low = bandEnergy(150, 500); // primer formante de o/u
  const mid = bandEnergy(500, 1100); // primer formante de a
  const high = bandEnergy(1500, 3200); // segundo formante de e/i
  const hiss = bandEnergy(4500, 9000); // s, z, ch
  const total = low + mid + high + 1e-12;

  if (hiss > total * 0.6) return { value: 'C', weight: 0.7 };

  // Color del sonido comparado con el promedio de esta misma voz (así sirve para voz grave o aguda)
  const bright = Math.log10((high + 1e-12) / (low + mid + 1e-12)); // agudos frente a graves: e/i
  const wide = Math.log10((mid + 1e-12) / (low + 1e-12)); // medios frente a graves: a
  const zb = norm(stats.bright, bright);
  const zw = norm(stats.wide, wide);
  let value;
  if (zb > 1.0) value = 'I';
  else if (zb > 0.35) value = 'E';
  else if (zb < -0.6 && zw < 0.3) value = open > 0.5 ? 'O' : 'H';
  else value = open > 0.55 || zw > 0.6 ? 'D' : 'A';
  return { value, weight: 0.45 + 0.55 * open };
}

// { value, weight } de la forma de boca que suena ahora, o null (boca en reposo)
export function getViseme() {
  if (!isSinging()) return null;
  freq ??= new Float32Array(analyser.frequencyBinCount);
  wave ??= new Float32Array(analyser.fftSize);
  const now = ctx.currentTime;
  const next = classify();
  // Una forma se mantiene un mínimo de tiempo; el peso sí sigue al volumen enseguida
  if (shape && now - shape.since < CAMBIO_MIN) {
    if (next && next.value === shape.value) shape.weight = next.weight;
    return shape.value ? shape : null;
  }
  if (!next) {
    if (shape?.value) shape = { value: null, weight: 0, since: now };
    return null;
  }
  if (!shape || shape.value !== next.value) shape = { ...next, since: now };
  else shape.weight = next.weight;
  return shape;
}
