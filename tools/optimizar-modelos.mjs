// Aligera los .glb de la escena para que carguen rápido y pesen menos en la tarjeta gráfica.
// Uso: node optimizar-modelos.mjs   (desde tools/; o: npm run optimizar)
//
// Lee los originales de "modelos originales/" (en la carpeta de CloudioNovena; si un original no está
// ahí todavía, se copia la primera vez desde su lugar en Assets) y escribe las versiones livianas en
// Assets. Así se puede correr cuantas veces se quiera sin ir perdiendo calidad.
//
// - Casa: une vértices repetidos, simplifica un poco las piezas con muchísimos triángulos, texturas a
//   WebP y geometría comprimida (EXT_meshopt_compression, la descomprime MeshoptDecoder en el navegador).
//   Además agrega copias muy simplificadas de los árboles (marcadas con extras.soloBosque) que usa el
//   bosque del fondo: se ven lejos y pesan una fracción.
// - Taza y gorro: texturas a WebP y el gorro con menos triángulos. Su geometría no se comprime ni
//   cuantiza: navidad.js mide la espuma de la taza en coordenadas de la malla.
import path from 'path';
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplifyPrimitive, transformPrimitive, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const BASE = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const ORIGINALES = path.join(BASE, 'modelos originales');

const MODELOS = [
  {
    archivo: 'Assets/navidad/casa_navidad.glb',
    texturas: { tamaño: 1024, calidad: 82 },
    // piezas con más triángulos de los que se notan (regalo, faroles): se simplifican un poco
    simplificar: { minTriangulos: 8000, ratio: 0.5, error: 0.0015 },
    bosque: { materiales: ['tree', 'snow_tree'], ratio: 0.2, error: 0.05 },
    comprimir: true,
  },
  { archivo: 'Assets/navidad/taza_cloudio.glb', texturas: { tamaño: 1024, calidad: 85 } },
  { archivo: 'Assets/navidad/gorro_cloudio.glb', simplificar: { minTriangulos: 10000, ratio: 0.4, error: 0.001 } },
];

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const triangulos = (mesh) => mesh.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);

for (const cfg of MODELOS) {
  const destino = path.join(BASE, cfg.archivo);
  const original = path.join(ORIGINALES, path.basename(cfg.archivo));
  if (!fs.existsSync(original)) {
    fs.mkdirSync(ORIGINALES, { recursive: true });
    fs.copyFileSync(destino, original);
    console.log('Original guardado en', path.relative(BASE, original));
  }
  const antes = fs.statSync(original).size;
  const doc = await io.read(original);
  const root = doc.getRoot();

  await doc.transform(dedup(), prune(), weld());

  // Copias livianas de los árboles para el bosque (antes de simplificar la casa)
  if (cfg.bosque) {
    let n = 0;
    for (const node of root.listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || !mesh.listPrimitives().some((p) => cfg.bosque.materiales.includes(p.getMaterial()?.getName()))) continue;
      // malla nueva con sus propios accesores (Mesh.clone() comparte las primitivas con el original)
      const copiaMalla = doc.createMesh(mesh.getName() + '_bosque');
      for (const orig of mesh.listPrimitives()) {
        const p = doc.createPrimitive().setMaterial(orig.getMaterial()).setMode(orig.getMode());
        for (const sem of orig.listSemantics()) p.setAttribute(sem, orig.getAttribute(sem).clone());
        if (orig.getIndices()) p.setIndices(orig.getIndices().clone());
        // la copia va en la raíz de la escena con su ubicación metida en los vértices: así no depende de
        // las transformaciones de los nodos (que la compresión cambia al cuantizar)
        transformPrimitive(p, node.getWorldMatrix());
        // las hojas son láminas sueltas: la simplificación normal no las reduce, la "sloppy" sí (de lejos no se nota)
        const idx = p.getIndices().getArray();
        const pos = p.getAttribute('POSITION').getArray();
        const objetivo = Math.max(3, Math.floor((idx.length / 3) * cfg.bosque.ratio) * 3);
        const [nuevos] = MeshoptSimplifier.simplifySloppy(new Uint32Array(idx), new Float32Array(pos), 3, null, objetivo, cfg.bosque.error);
        p.setIndices(doc.createAccessor().setType('SCALAR').setArray(nuevos).setBuffer(p.getIndices().getBuffer()));
        copiaMalla.addPrimitive(p);
      }
      const copia = doc.createNode(node.getName() + '_bosque').setMesh(copiaMalla).setExtras({ soloBosque: true });
      root.listScenes().forEach((s) => s.addChild(copia));
      console.log(`  bosque: ${node.getName()} ${Math.round(triangulos(mesh))} → ${Math.round(triangulos(copiaMalla))} triángulos`);
      n++;
    }
    console.log(`  ${n} árboles con copia liviana para el bosque`);
  }

  // Piezas con demasiados triángulos
  if (cfg.simplificar) {
    for (const mesh of root.listMeshes()) {
      if (mesh.getName().endsWith('_bosque') || triangulos(mesh) < cfg.simplificar.minTriangulos) continue;
      const antesT = triangulos(mesh);
      for (const p of mesh.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: cfg.simplificar.ratio, error: cfg.simplificar.error });
      console.log(`  ${mesh.getName()}: ${Math.round(antesT)} → ${Math.round(triangulos(mesh))} triángulos`);
    }
  }

  if (cfg.texturas) {
    await doc.transform(textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [cfg.texturas.tamaño, cfg.texturas.tamaño],
      quality: cfg.texturas.calidad,
    }));
  }
  await doc.transform(prune());
  if (cfg.comprimir) await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

  await io.write(destino, doc);
  const despues = fs.statSync(destino).size;
  const tris = root.listMeshes().filter((m) => !m.getName().endsWith('_bosque')).reduce((n, m) => n + triangulos(m), 0);
  console.log(`${cfg.archivo}: ${(antes / 1048576).toFixed(1)} MB → ${(despues / 1048576).toFixed(1)} MB, ${Math.round(tris)} triángulos`);
}
