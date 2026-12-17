// Mide hacia dónde mira Cloudio en cada animación del GLB final, para ajustar "correcciones".
// Uso: npm run medir   (o: node medir.mjs ruta/al/modelo.glb)
//
// giro: hacia qué lado apuntan pecho y cabeza (0° = de frente; compáralo con Idle)
// inclinación: cabeza hacia arriba (+) o hacia abajo (-)
// de pie: si la cabeza queda por encima de la cadera en todos los frames
import path from 'path';
import fs from 'fs';
import * as THREE from 'three';
import { loadGlbSkeleton } from './fbx.mjs';

const config = JSON.parse(fs.readFileSync(path.resolve('animaciones.json'), 'utf8'));
// En CloudioNovena mide el modelo que usa la app
const file = path.resolve(process.argv[2] ?? config.salida);
const { root, clips } = loadGlbSkeleton(file);
const bone = (n) => root.getObjectByName('mixamorig' + n);
const pos = (n) => bone(n).getWorldPosition(new THREE.Vector3());
const deg = THREE.MathUtils.radToDeg;

const yawOfLine = (left, right) => {
  const side = pos(left).sub(pos(right));
  return deg(Math.atan2(-side.z, side.x));
};

// Pie: dirección talón (Foot) -> punta (ToeBase); 0° = hacia adelante, + = hacia afuera
const footOut = (side) => {
  const d = pos(side + 'ToeBase').sub(pos(side + 'Foot'));
  const a = deg(Math.atan2(d.x, d.z));
  return side === 'Left' ? a : -a; // la izquierda de Cloudio es +X
};

console.log('animación            pecho(giro)  cabeza(giro)  cabeza(inclinación)  pies hacia afuera (izq/der)  tobillos  de pie');
for (const clip of clips) {
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  let chest = 0, headYaw = 0, headPitch = 0, footL = 0, footR = 0, ankles = 0, n = 0, upright = true;
  for (let t = 0; t <= clip.duration; t += 0.1) {
    mixer.setTime(t);
    root.updateMatrixWorld(true);
    chest += yawOfLine('LeftArm', 'RightArm');
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(bone('Head').getWorldQuaternion(new THREE.Quaternion()));
    headYaw += deg(Math.atan2(fwd.x, fwd.z));
    headPitch += deg(Math.atan2(fwd.y, Math.hypot(fwd.x, fwd.z)));
    footL += footOut('Left');
    footR += footOut('Right');
    ankles += pos('LeftFoot').distanceTo(pos('RightFoot'));
    if (pos('Head').y <= pos('Hips').y) upright = false;
    n++;
  }
  const f = (v) => `${(v / n).toFixed(0)}°`.padStart(6);
  console.log(`${clip.name.padEnd(20)} ${f(chest)}       ${f(headYaw)}        ${f(headPitch)}             ${f(footL)} / ${f(footR)}         ${(ankles / n).toFixed(2)}     ${upright ? 'sí' : 'NO'}`);
  action.stop();
  mixer.uncacheRoot(root);
}
