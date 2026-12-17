// CloudioNovena: deja el Idle (y los bailes de "conservar") del modelo de CLOUDIOLIPSYNC y le agrega las animaciones de
// animaciones.json (Drinking y Happy Idle). Parte de CloudioLipsync_original.glb (el modelo ya
// procesado: blendshapes, axilas, pose y textura), así se puede correr cuantas veces se quiera.
// Uso: npm run animaciones
// Basado en tools/combinar-animaciones.mjs de CLOUDIOLIPSYNC.
//
// Correcciones que aplica:
// - Cadera (Hips): pasa del espacio del FBX (Y arriba) al del Armature del GLB (Blender, Z arriba).
// - Se descarta el track "Armature" del FBX (acostaría al modelo).
// - Si la cadera se desplaza más de "enElSitioCm" por el piso, la animación queda en el sitio.
// - "correcciones" por hueso, en grados: giro (eje vertical, + = hacia la izquierda de Cloudio),
//   inclinación (+ = mirar más arriba) y apertura (+ = abrir el hueso hacia afuera, p.ej. separar
//   una pierna). Giran el hueso y todo lo que cuelga de él, en todos los frames.
//   Con "tramo": [t0, t1, t2, t3] (segundos) la corrección solo actúa en ese rato: entra de t0 a t1,
//   queda completa hasta t2 y se va hasta t3.
// - "nivelar": { hueso, tiempo, max }: el hueso (p.ej. la mano con la taza) no gira más de "max"
//   grados respecto a como está en "tiempo" (en el mundo), así la taza no se voltea al beber.
// - "ajusteBlender": archivo con el ajuste de pose hecho a mano en Blender (tools/exportar_ajuste_blender.py):
//   giros por hueso y por instante, en el mundo. Se aplica al final, si el archivo existe.
import path from 'path';
import fs from 'fs';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { loadFbx, sanitize } from './fbx.mjs';

const configPath = path.resolve(process.argv[2] ?? 'animaciones.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const rel = (p) => path.resolve(path.dirname(configPath), p);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(rel(config.base));
const root = doc.getRoot();
const buffer = root.listBuffers()[0];

const nodes = new Map(root.listNodes().map((n) => [sanitize(n.getName()), n]));
const armature = nodes.get('Armature');
const qArmInv = new THREE.Quaternion(...armature.getRotation()).invert();

// Se queda la animación Idle del GLB (y las de "conservar", p.ej. los bailes); las demás se borran
const conservar = new Set(['Idle', ...(config.conservar ?? [])]);
for (const a of root.listAnimations()) {
  if (conservar.has(a.getName())) continue;
  for (const s of a.listSamplers()) {
    s.getInput()?.dispose();
    s.getOutput()?.dispose();
  }
  a.listChannels().forEach((c) => c.dispose());
  a.listSamplers().forEach((s) => s.dispose());
  a.dispose();
}

// Altura de la cadera de Cloudio en el Idle (espacio del Armature del GLB). Los FBX nuevos vienen de
// otro personaje de Mixamo, con otra altura de cadera: su desplazamiento se escala a la de Cloudio.
const idleAnim = root.listAnimations().find((a) => a.getName() === 'Idle');
const hipsNode = nodes.get('mixamorigHips');
const idleHips = idleAnim.listChannels().find((c) => c.getTargetNode() === hipsNode && c.getTargetPath() === 'translation');
const idleHipsLength = new THREE.Vector3().fromArray(idleHips.getSampler().getOutput().getArray(), 0).length();

const UP = new THREE.Vector3(0, 1, 0);
const deg2rad = THREE.MathUtils.degToRad;

// Rotación de mundo para un hueso. Ejes de Cloudio (por defecto): mira hacia +Z y su izquierda es +X.
// Con ejes "pie", inclinación y apertura usan la dirección horizontal en la que apunta ese pie
// (del hueso a su primer hijo), así funcionan aunque el pie esté girado hacia afuera.
function correctionRotation({ giro, inclinacion, apertura, ejes }, side, bone, out) {
  const yaw = new THREE.Quaternion().setFromAxisAngle(UP, deg2rad(giro));
  if (ejes !== 'pie') {
    // Ejes de Cloudio: girar = Y, inclinar hacia arriba = X negativo, abrir hacia afuera = Z (con signo por lado)
    return out
      .copy(yaw)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), deg2rad(-inclinacion)))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg2rad(side * apertura)));
  }
  const child = bone.children.find((c) => c.isBone);
  const forward = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3()));
  forward.y = 0;
  forward.normalize().applyQuaternion(yaw);
  const lateral = new THREE.Vector3().crossVectors(forward, UP).normalize(); // + inclinación = punta arriba
  return out
    .setFromAxisAngle(forward, deg2rad(side * apertura)) // + apertura = sube el borde de afuera
    .multiply(new THREE.Quaternion().setFromAxisAngle(lateral, deg2rad(inclinacion)))
    .multiply(yaw);
}

// Gira cada hueso indicado alrededor de ejes del mundo (del FBX): local' = P⁻¹ · R · P · local
// Peso de una corrección con tramo [t0, t1, t2, t3] en el tiempo t (suave al entrar y al salir)
function tramoWeight(tramo, t) {
  if (!tramo) return 1;
  const [t0, t1, t2, t3] = tramo;
  const smooth = (x) => x * x * (3 - 2 * x);
  if (t <= t0 || t >= t3) return 0;
  if (t < t1) return smooth((t - t0) / (t1 - t0));
  if (t > t2) return smooth((t3 - t) / (t3 - t2));
  return 1;
}

function applyCorrections(fbx, clip, corrections, name) {
  const mixer = new THREE.AnimationMixer(fbx);
  mixer.clipAction(clip).play();
  const results = [];
  const I = new THREE.Quaternion();
  for (const [boneName, { giro = 0, inclinacion = 0, apertura = 0, ejes = 'cuerpo', tramo }] of Object.entries(corrections)) {
    const track = clip.tracks.find((t) => t.name === `mixamorig${boneName}.quaternion`);
    const bone = fbx.getObjectByName(`mixamorig${boneName}`);
    if (!track || !bone) {
      console.warn(`  ${name}: no existe el hueso ${boneName}, se omite la corrección`);
      continue;
    }
    const side = boneName.includes('Right') ? -1 : 1;
    const params = { giro, inclinacion, apertura, ejes };
    const R = new THREE.Quaternion(), P = new THREE.Quaternion(), Pinv = new THREE.Quaternion(), q = new THREE.Quaternion();
    const values = new Float32Array(track.values.length);
    for (let k = 0; k < track.times.length; k++) {
      mixer.setTime(track.times[k]);
      fbx.updateMatrixWorld(true);
      correctionRotation(params, side, bone, R);
      R.slerpQuaternions(I, R.clone(), tramoWeight(tramo, track.times[k]));
      bone.parent.getWorldQuaternion(P);
      Pinv.copy(P).invert();
      q.fromArray(track.values, k * 4).premultiply(P).premultiply(R).premultiply(Pinv).toArray(values, k * 4);
    }
    results.push([track, values]);
    console.log(`  ${name}: ${boneName} giro ${giro}°, inclinación ${inclinacion}°, apertura ${apertura}°${ejes === 'pie' ? ' (ejes del pie)' : ''}${tramo ? ` (de ${tramo[0]} a ${tramo[3]} s)` : ''}`);
  }
  // Se asignan al final para que todos los cálculos usen la animación original
  for (const [track, values] of results) track.values = values;
  mixer.stopAllAction();
  mixer.uncacheRoot(fbx);
}

// Limita cuánto gira un hueso en el mundo respecto a su orientación en "tiempo"
function applyLevel(fbx, clip, { hueso, tiempo, max }, name) {
  const track = clip.tracks.find((t) => t.name === `mixamorig${hueso}.quaternion`);
  const bone = fbx.getObjectByName(`mixamorig${hueso}`);
  if (!track || !bone) return console.warn(`  ${name}: no existe el hueso ${hueso}, no se nivela`);
  const mixer = new THREE.AnimationMixer(fbx);
  mixer.clipAction(clip).play();
  mixer.setTime(tiempo);
  fbx.updateMatrixWorld(true);
  const ref = bone.getWorldQuaternion(new THREE.Quaternion());
  const refInv = ref.clone().invert();
  const I = new THREE.Quaternion(), W = new THREE.Quaternion(), D = new THREE.Quaternion(), P = new THREE.Quaternion();
  const values = new Float32Array(track.values.length);
  const limit = THREE.MathUtils.degToRad(max);
  let worst = 0;
  for (let k = 0; k < track.times.length; k++) {
    mixer.setTime(track.times[k]);
    fbx.updateMatrixWorld(true);
    bone.getWorldQuaternion(W);
    D.copy(W).multiply(refInv); // giro en el mundo respecto a la referencia
    const angle = 2 * Math.acos(Math.min(1, Math.abs(D.w)));
    worst = Math.max(worst, angle);
    if (angle > limit) D.slerpQuaternions(I, D.clone(), limit / angle);
    W.copy(D).multiply(ref);
    bone.parent.getWorldQuaternion(P);
    W.premultiply(P.invert()).toArray(values, k * 4);
  }
  track.values = values;
  mixer.stopAllAction();
  mixer.uncacheRoot(fbx);
  console.log(`  ${name}: ${hueso} nivelado, giraba hasta ${THREE.MathUtils.radToDeg(worst).toFixed(0)}°, ahora máx ${max}°`);
}

// Ajuste hecho en Blender: giro de mundo por hueso en cada instante (relativo al del padre)
function applyBlenderAdjust(fbx, clip, file, name) {
  if (!fs.existsSync(rel(file))) return;
  const { huesos } = JSON.parse(fs.readFileSync(rel(file), 'utf8'));
  const mixer = new THREE.AnimationMixer(fbx);
  mixer.clipAction(clip).play();
  const a = new THREE.Quaternion(), b = new THREE.Quaternion(), R = new THREE.Quaternion(), P = new THREE.Quaternion(), Pinv = new THREE.Quaternion();
  const sampleAt = (s, t) => {
    let i = 0;
    while (i < s.length - 2 && s[i + 1][0] <= t) i++;
    const u = THREE.MathUtils.clamp((t - s[i][0]) / Math.max(1e-6, s[i + 1][0] - s[i][0]), 0, 1);
    a.set(s[i][1], s[i][2], s[i][3], s[i][4]);
    b.set(s[i + 1][1], s[i + 1][2], s[i + 1][3], s[i + 1][4]);
    return R.slerpQuaternions(a, b, u);
  };
  const results = [];
  for (const [boneName, samples] of Object.entries(huesos)) {
    const track = clip.tracks.find((t) => t.name === `mixamorig${boneName}.quaternion`);
    const bone = fbx.getObjectByName(`mixamorig${boneName}`);
    if (!track || !bone || samples.length < 2) continue;
    const values = new Float32Array(track.values.length);
    for (let k = 0; k < track.times.length; k++) {
      mixer.setTime(track.times[k]);
      fbx.updateMatrixWorld(true);
      sampleAt(samples, track.times[k]);
      bone.parent.getWorldQuaternion(P);
      Pinv.copy(P).invert();
      new THREE.Quaternion().fromArray(track.values, k * 4).premultiply(P).premultiply(R).premultiply(Pinv).toArray(values, k * 4);
    }
    results.push([track, values]);
  }
  for (const [track, values] of results) track.values = values;
  mixer.stopAllAction();
  mixer.uncacheRoot(fbx);
  console.log(`  ${name}: ajuste de Blender en ${results.length} huesos (${file})`);
}

for (const { nombre: name, fbx: file, correcciones, nivelar, ajusteBlender } of config.animaciones) {
  const fbx = loadFbx(rel(file));
  const clip = fbx.animations[0];
  let fbxArm = null;
  fbx.traverse((o) => { if (o.name === 'Armature') fbxArm = o; });
  const fix = qArmInv.clone().multiply(fbxArm ? fbxArm.quaternion : new THREE.Quaternion());

  if (correcciones) applyCorrections(fbx, clip, correcciones, name);
  if (nivelar) applyLevel(fbx, clip, nivelar, name);
  if (ajusteBlender) applyBlenderAdjust(fbx, clip, ajusteBlender, name);

  const anim = doc.createAnimation(name);
  let count = 0;
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const nodeName = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    if (nodeName === 'Armature') continue;
    const node = nodes.get(nodeName);
    if (!node) {
      console.warn(`  ${name}: hueso ${nodeName} no existe en el GLB, se omite`);
      continue;
    }

    const values = Float32Array.from(track.values);
    // Solo los hijos directos del Armature (Hips) necesitan pasar al espacio del GLB
    if (node.getParentNode() === armature) {
      if (prop === 'quaternion') {
        const q = new THREE.Quaternion();
        for (let i = 0; i < values.length; i += 4) q.fromArray(values, i).premultiply(fix).toArray(values, i);
      } else if (prop === 'position') {
        // En el espacio del FBX (Y arriba) x/z es el desplazamiento por el piso
        let span = 0;
        for (const k of [0, 2]) {
          let mn = Infinity, mx = -Infinity;
          for (let i = k; i < values.length; i += 3) { mn = Math.min(mn, values[i]); mx = Math.max(mx, values[i]); }
          span = Math.max(span, mx - mn);
        }
        if (span > config.enElSitioCm) {
          for (let i = 0; i < values.length; i += 3) values[i] = values[i + 2] = 0;
          console.log(`  ${name}: se movía ${span.toFixed(0)} cm, queda en el sitio`);
        }
        const v = new THREE.Vector3();
        for (let i = 0; i < values.length; i += 3) v.fromArray(values, i).applyQuaternion(fix).toArray(values, i);
        const ratio = idleHipsLength / v.fromArray(values, 0).length();
        for (let i = 0; i < values.length; i++) values[i] *= ratio;
        console.log(`  ${name}: cadera escalada × ${ratio.toFixed(3)} a la altura de Cloudio`);
      }
    }

    const targetPath = { quaternion: 'rotation', position: 'translation', scale: 'scale' }[prop];
    const sampler = doc.createAnimationSampler()
      .setInput(doc.createAccessor().setType('SCALAR').setArray(Float32Array.from(track.times)).setBuffer(buffer))
      .setOutput(doc.createAccessor().setType(prop === 'quaternion' ? 'VEC4' : 'VEC3').setArray(values).setBuffer(buffer))
      .setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(
      doc.createAnimationChannel().setTargetNode(node).setTargetPath(targetPath).setSampler(sampler)
    );
    count++;
  }
  console.log(`${name}: ${clip.duration.toFixed(2)} s, ${count} tracks`);
}

await io.write(rel(config.salida), doc);
console.log('Escrito', rel(config.salida));
