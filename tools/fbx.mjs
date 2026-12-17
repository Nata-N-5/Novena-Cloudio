// Carga FBX y GLB en Node sin navegador (sin texturas), compartido por los scripts de tools/
import fs from 'fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

globalThis.self = globalThis;
THREE.TextureLoader.prototype.load = () => new THREE.Texture();

export const sanitize = THREE.PropertyBinding.sanitizeNodeName;

export function loadFbx(file) {
  const buf = fs.readFileSync(file);
  // FBXLoader avisa por consola de cosas que no importan aquí (texturas, etc.)
  const { warn, log } = console;
  console.warn = console.log = () => {};
  try {
    return new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  } finally {
    console.warn = warn;
    console.log = log;
  }
}

// Esqueleto + animaciones de un GLB como objetos de three (sin mallas)
export function loadGlbSkeleton(file) {
  const b = fs.readFileSync(file);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.slice(20, 20 + jsonLength).toString());
  const bin = b.slice(20 + jsonLength + 8);
  const read = (index) => {
    const a = json.accessors[index], view = json.bufferViews[a.bufferView];
    const size = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const offset = bin.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0);
    return new Float32Array(bin.buffer.slice(offset, offset + a.count * size * 4));
  };

  const nodes = json.nodes.map((n) => {
    const o = new THREE.Object3D();
    o.name = sanitize(n.name || '');
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const root = new THREE.Group();
  json.scenes[0].nodes.forEach((i) => root.add(nodes[i]));

  const paths = { rotation: 'quaternion', translation: 'position', scale: 'scale' };
  const clips = (json.animations || []).map((a) => new THREE.AnimationClip(a.name, -1, a.channels.map((c) => {
    const s = a.samplers[c.sampler];
    const Track = c.target.path === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
    return new Track(`${nodes[c.target.node].name}.${paths[c.target.path]}`, read(s.input), read(s.output));
  })));

  return { root, clips };
}
