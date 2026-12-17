// Resumen de un .glb: mallas, triángulos, texturas y su tamaño. Uso: node inspeccionar.mjs archivo.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const r = doc.getRoot();
let tris = 0, verts = 0, prims = 0;
const porMalla = [];
for (const m of r.listMeshes()) {
  let t = 0, v = 0;
  for (const p of m.listPrimitives()) {
    prims++;
    const n = p.getIndices() ? p.getIndices().getCount() / 3 : p.getAttribute('POSITION').getCount() / 3;
    t += n; v += p.getAttribute('POSITION').getCount();
  }
  tris += t; verts += v;
  porMalla.push([m.getName(), Math.round(t), v, m.listPrimitives().length]);
}
porMalla.sort((a, b) => b[1] - a[1]);
console.log('nodos', r.listNodes().length, 'mallas', r.listMeshes().length, 'primitivas', prims, 'triángulos', Math.round(tris), 'vértices', verts, 'materiales', r.listMaterials().length);
console.log('mallas con más triángulos:'); for (const x of porMalla.slice(0, 25)) console.log('  ', x.join(' | '));
let texBytes = 0;
for (const t of r.listTextures()) { const sz = t.getSize(); texBytes += t.getImage().byteLength; console.log('tex', t.getName(), t.getMimeType(), sz?.join('x'), (t.getImage().byteLength / 1024).toFixed(0) + 'KB'); }
console.log('texturas total', (texBytes / 1048576).toFixed(1), 'MB', 'extensiones', r.listExtensionsUsed().map(e => e.extensionName).join(','));
