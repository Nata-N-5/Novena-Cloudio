import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Entorno de navidad: cielo de invierno, piso de nieve que llega hasta el horizonte,
// la casa de jengibre detrás de Cloudio, nieve cayendo y el gorrito en la cabeza.
// Todas las medidas van × la altura de Cloudio (H), así no dependen de la escala del modelo.

export const CASA_URL = 'Assets/navidad/casa_navidad.glb';
export const GORRO_URL = 'Assets/navidad/gorro_navidad.glb';
export const TAZA_URL = 'Assets/navidad/taza_chocolate.glb';
// Gorro y taza tal como quedaron en Blender (tools/exportar_accesorios_blender.py)
export const ACCESORIOS_URL = 'Assets/navidad/accesorios.json';

const CASA = {
  height: 3.5, // alto total del modelo (casa + árboles) × H
  z: -1.5, // dónde queda el borde delantero de su piso de nieve × H (0 = pies de Cloudio)
  x: 0, // corrimiento a los lados × H
  rotationY: -Math.PI / 2, // radianes: así queda de frente (puerta y letrero hacia la cámara)
  groundLift: 0.745 / 18.22, // el piso de nieve del modelo empieza esta fracción por encima de su base
};

// Nieve con textura (Assets/navidad/nieve_*.jpg): se usa en el piso y en la nieve de la casa
const NIEVE_TEX = {
  color: 'Assets/navidad/nieve_color.jpg',
  normal: 'Assets/navidad/nieve_normal.jpg',
  ao: 'Assets/navidad/nieve_ao.jpg',
  tile: 1.6, // cada repetición de la textura mide esto × H
  tinte: 0xffffff, // multiplica el color de la textura
  relieve: 0.9, // fuerza del mapa de normales
  sombras: 0.7, // fuerza del mapa de oclusión
  casa: ['polySurface3314', 'rock'], // piezas del suelo de nieve de la casa (el techo y el muñeco no)
};

// Bosque del fondo: copias de los árboles de la casa
const BOSQUE = {
  cantidad: 70,
  zona: { x: 28, zCerca: 4.5, zLejos: 26 }, // × H: ancho a cada lado y profundidad (detrás de Cloudio)
  libreCasa: 2.6, // no se ponen árboles a menos de esto × H del centro de la casa
  escala: [0.8, 1.6], // × el tamaño de los árboles de la casa
  semilla: 2026, // cambiarla reparte los árboles de otra forma
};

const PISO = {
  size: 400, // lado del piso × H
  flat: 4, // radio plano alrededor de Cloudio y la casa × H
  hills: 0.6, // altura máxima de las lomas del fondo × H
};

const NIEVE = {
  // Capas de copos: cantidad, tamaño × H y velocidad de caída × H por segundo
  layers: [
    { count: 3500, size: 0.012, speed: 0.18 },
    { count: 1200, size: 0.022, speed: 0.26 },
    { count: 250, size: 0.035, speed: 0.34 },
  ],
  width: 7, // ancho de la zona con nieve × H
  depth: 9, // profundidad (desde detrás de la casa hasta la cámara) × H
  height: 3.5, // alto × H
  wind: 0.06, // vaivén lateral × H
};

// Taza de chocolate: aparece en la mano mientras Cloudio hace Drinking
const TAZA = {
  height: 0.1, // alto × H
  holdTime: 1.0, // s de Drinking en que la taza se ve en la mano, derecha, para medir dónde va
  offset: [0.0, 0.0, 0.035], // corrimiento en ese instante × H (x = izquierda de Cloudio, y = arriba, z = hacia la cámara)
  turn: 0, // giro de la taza sobre su eje (radianes), para acomodar el asa
  pop: 8, // qué tan rápido aparece/desaparece
  // Mientras sube y baja la taza va derecha (no se la echa encima); solo se inclina cerca de la boca.
  // Altura de la taza respecto al hueso de la cabeza × H: desde la primera empieza a inclinarse, en la segunda ya del todo
  sorbo: [-0.09, -0.055], // en el sorbo (SORBO en main.js) la taza llega a -0.053
  // Después del sorbo la taza queda sin espuma (y se ve el chocolate). La espuma está en la misma malla
  // que la taza: se reconoce por la altura y el color de la textura. Medidas en coordenadas de la malla
  // de taza_cloudio.glb (va de -0.5 a 0.5 de alto).
  espuma: {
    trago: 0.45,        // s con la taza en la boca hasta que se acaba la espuma
    sobre: 0.14,        // todo triángulo por encima de esta altura es espuma
    borde: 0.11,        // y desde aquí, lo que es claro en la textura (brillo > brillo)
    brillo: 150,        // 0 a 255
    chocolate: { y: 0.128, centro: [0, 0.112], radio: 0.315, color: 0x3a1d10 }, // superficie del chocolate
  },
};

// Librito de la novena junto a Cloudio: al hacerle clic se abre la revista (revista.js)
const LIBRO = {
  portada: 'Assets/novena/portada.jpg',
  pos: [0.8, 0.12, 0.22], // x (+ = a la derecha; se corre a la esquina según la pantalla, ver esquina), altura sobre la nieve y z (+ = hacia la cámara) × H
  alto: 0.7, ancho: 0.5, grosor: 0.09, // × H: un libro grande
  giro: -0.42, // radianes: girado hacia Cloudio y la cámara
  inclinacion: -0.1, // hacia atrás
  flotar: 0.012, // sube y baja × H
  esquina: 0.74, // dónde va el centro del libro: fracción de la mitad derecha de la pantalla (1 = el borde)
  libre: 0.34, // espacio que se deja a Cloudio desde su centro × H (para no taparle la mano con la taza)
  lejos: 1.0, // lo más lejos de Cloudio que se pone (centro del libro × H): en pantallas anchas no se va hasta la esquina
};

const GORRO = {
  band: 0.14, // la cabeza se mide en esta franja de arriba × H (todo el grumo de arriba)
  width: 1.12, // ancho del gorro × ancho de esa franja
  sink: 0.42, // cuánto se hunde en la cabeza × alto del gorro
  tilt: -0.18, // inclinación hacia un lado (radianes)
  forward: 0.0, // corrimiento hacia adelante × ancho de la cabeza
};

// Colores del cielo (arriba -> horizonte). La niebla usa el del horizonte para que el piso se funda con él.
const CIELO = ['#01030f', '#061033', '#1a3274', '#4561a8'];
const HORIZONTE = new THREE.Color('#5a74b8');

// Iluminación nocturna (intensidades; las distancias van × H)
const LUZ = {
  exposicion: 1.0,
  luna: { color: 0xa9c2ff, intensidad: 1.5, desde: [-2.2, 4.5, 2.6] }, // da la sombra de Cloudio en la nieve
  frente: { color: 0xffe4c4, intensidad: 1.3, desde: [2.4, 1.6, 3.2] }, // luz cálida suave en la cara
  contorno: { color: 0xffb468, intensidad: 2.4, desde: [0.6, 1.6, -3] }, // brillo de la casa en el borde de Cloudio
  contornoFrio: { color: 0x8fb0ff, intensidad: 1.6, desde: [-1.5, 1.2, -2.5] },
  cielo: { arriba: 0x3a5bb0, abajo: 0x9fb6ee, intensidad: 0.5 },
  casa: [ // luces cálidas que salen de la puerta y las ventanas (x, y, z × H, intensidad × H²)
    { pos: [0, 1.1, -0.9], intensidad: 1.6, alcance: 3.0 },
    { pos: [-0.8, 1.2, -1.0], intensidad: 1.0, alcance: 2.4 },
    { pos: [0.8, 1.2, -1.0], intensidad: 1.0, alcance: 2.4 },
  ],
  colorCasa: 0xffa14a,
  brilloCasa: 2.6, // multiplica el brillo de ventanas, faroles y bombillos de la casa
  bloom: { strength: 0.6, radius: 0.5, threshold: 1.6 }, // solo brilla lo que pasa de 'threshold' (las luces de la casa)
  entorno: 0.55, // reflejos del entorno nocturno en los materiales
  estrellas: 1800,
  destellos: 2600, // chispitas sobre la nieve
};

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture() {
  return canvasTexture(4, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, CIELO[0]);
    grad.addColorStop(0.25, CIELO[1]);
    grad.addColorStop(0.42, CIELO[2]);
    grad.addColorStop(0.5, CIELO[3]); // horizonte en el centro: la cámara mira recto
    grad.addColorStop(1, CIELO[3]);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

let snowMaterialCache = null;
function snowMaterial() {
  if (snowMaterialCache) return snowMaterialCache;
  const loader = new THREE.TextureLoader();
  const load = (url, srgb) => {
    const t = loader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  snowMaterialCache = new THREE.MeshStandardMaterial({
    map: load(NIEVE_TEX.color, true),
    normalMap: load(NIEVE_TEX.normal),
    normalScale: new THREE.Vector2(NIEVE_TEX.relieve, NIEVE_TEX.relieve),
    aoMap: load(NIEVE_TEX.ao),
    aoMapIntensity: NIEVE_TEX.sombras,
    color: NIEVE_TEX.tinte, roughness: 0.82, metalness: 0, envMapIntensity: 0.9,
  });
  return snowMaterialCache;
}

// UV desde arriba en coordenadas del mundo: la textura tiene el mismo tamaño en el piso y en la casa
function worldTopUv(mesh, H) {
  mesh.updateMatrixWorld(true);
  const pos = mesh.geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3();
  const tile = NIEVE_TEX.tile * H;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    uv[i * 2] = v.x / tile;
    uv[i * 2 + 1] = -v.z / tile;
  }
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function flakeTexture() {
  return canvasTexture(64, 64, (g, w) => {
    const r = w / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, w);
  });
}

// Ruido suave (suma de senos) para las lomas
function hill(x, z) {
  return (
    Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.09) * 0.5 +
    Math.sin(x * 0.23 + z * 0.17 + 2.1) * 0.3 +
    Math.cos(x * 0.05 - z * 0.07) * 0.4
  ) * 0.5 + 0.5;
}

// Altura del piso (lomas lejos, plano cerca) en x, z del mundo, sin contar floorY
function groundHeight(x, z, H) {
  x /= H;
  z /= H;
  const r = Math.hypot(x, z + 2); // centro algo detrás de Cloudio, donde está la casa
  const far = THREE.MathUtils.smoothstep(r, PISO.flat, PISO.flat * 4);
  return hill(x, z) * far * PISO.hills * H;
}

function createGround(H, floorY) {
  const size = PISO.size * H;
  const geo = new THREE.PlaneGeometry(size, size, 220, 220);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i), H));
  geo.computeVertexNormals();

  const ground = new THREE.Mesh(geo, snowMaterial());
  worldTopUv(ground, H);
  ground.receiveShadow = true;
  ground.position.y = floorY - 0.002 * H; // apenas debajo de la sombra
  ground.renderOrder = -1;
  return ground;
}

function createSnowfall(H, floorY, cameraZ) {
  const group = new THREE.Group();
  const tex = flakeTexture();
  const W = NIEVE.width * H, D = NIEVE.depth * H, Y = NIEVE.height * H;
  const zFar = cameraZ - D;
  const layers = NIEVE.layers.map((layer) => {
    const positions = new Float32Array(layer.count * 3);
    const phase = new Float32Array(layer.count);
    for (let i = 0; i < layer.count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * W;
      positions[i * 3 + 1] = floorY + Math.random() * Y;
      positions[i * 3 + 2] = zFar + Math.random() * D;
      phase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: tex, size: layer.size * H, transparent: true, depthWrite: false,
      color: 0xffffff, opacity: 0.95, sizeAttenuation: true, toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    group.add(points);
    return { ...layer, positions, phase, geo };
  });

  function update(dt, time) {
    for (const l of layers) {
      const p = l.positions;
      const fall = l.speed * H * dt;
      for (let i = 0; i < l.count; i++) {
        const k = i * 3;
        const ph = l.phase[i];
        p[k + 1] -= fall * (0.75 + 0.5 * ((ph * 7) % 1));
        p[k] += Math.sin(time * 0.8 + ph) * NIEVE.wind * H * dt;
        p[k + 2] += Math.cos(time * 0.6 + ph * 1.3) * NIEVE.wind * 0.5 * H * dt;
        if (p[k + 1] < floorY) {
          p[k + 1] += Y;
          p[k] = (Math.random() - 0.5) * W;
        }
      }
      l.geo.attributes.position.needsUpdate = true;
    }
  }
  return { group, update };
}

// Estrellas en una cúpula lejana; titilan cambiando su color (mezcla aditiva)
function createStars(H) {
  const n = LUZ.estrellas, R = 160 * H;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), base = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const az = Math.random() * Math.PI * 2;
    const el = THREE.MathUtils.degToRad(4 + Math.pow(Math.random(), 0.7) * 80);
    pos.set([Math.cos(el) * Math.sin(az) * R, Math.sin(el) * R, -Math.cos(el) * Math.cos(az) * R], i * 3);
    base[i] = Math.pow(Math.random(), 3) * 1.6 + 0.25 * THREE.MathUtils.smoothstep(el, 0.1, 0.6);
    ph[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: flakeTexture(), size: 2.6, sizeAttenuation: false, vertexColors: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -2;
  return {
    object: points,
    update(time) {
      for (let i = 0; i < n; i++) {
        const tw = base[i] * (0.65 + 0.35 * Math.sin(time * (1.3 + (ph[i] % 2)) + ph[i]));
        col[i * 3] = tw * 0.85; col[i * 3 + 1] = tw * 0.92; col[i * 3 + 2] = tw;
      }
      geo.attributes.color.needsUpdate = true;
    },
  };
}

// Chispitas sobre la nieve, cerca de Cloudio
function createSparkles(H, floorY) {
  const n = LUZ.destellos;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(Math.random()) * 4.5 * H, a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r * 1.4, floorY + 0.004 * H, Math.sin(a) * r * 0.8 + 0.6 * H], i * 3);
    ph[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    map: flakeTexture(), size: 0.011 * H, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    object: points,
    update(time) {
      for (let i = 0; i < n; i++) {
        const v = Math.pow(Math.max(0, Math.sin(time * (0.8 + (ph[i] % 1.5)) + ph[i])), 14) * 1.4;
        col[i * 3] = v * 0.9; col[i * 3 + 1] = v * 0.95; col[i * 3 + 2] = v;
      }
      geo.attributes.color.needsUpdate = true;
    },
  };
}

// Entorno para los reflejos: cielo nocturno, nieve que rebota luz y el brillo cálido de la casa detrás
function nightEnvironment(renderer) {
  const env = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 24);
  const colors = [];
  const top = new THREE.Color(0x0a1640), hor = new THREE.Color(0x3a5aa6), low = new THREE.Color(0xa8bde8), c = new THREE.Color();
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 10;
    if (y > 0) c.copy(hor).lerp(top, Math.pow(y, 0.6));
    else c.copy(hor).lerp(low, Math.min(1, -y * 3));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(LUZ.colorCasa).multiplyScalar(2.2) }));
  glow.position.set(0, 0.5, -9);
  env.add(glow);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  return texture;
}

function setDir(light, [x, y, z], H) {
  light.position.set(x, y, z).normalize().multiplyScalar(8 * H);
}

function setupLighting({ scene, renderer, bloomPass, lights, H, floorY, model }) {
  if (renderer) {
    renderer.toneMappingExposure = LUZ.exposicion;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.environment = nightEnvironment(renderer);
    scene.environmentIntensity = LUZ.entorno;
  }
  if (bloomPass) Object.assign(bloomPass, LUZ.bloom);

  const hemi = new THREE.HemisphereLight(LUZ.cielo.arriba, LUZ.cielo.abajo, LUZ.cielo.intensidad);
  scene.add(hemi);

  // Luna: la única luz con sombra
  const moon = lights?.fill ?? new THREE.DirectionalLight();
  moon.color.setHex(LUZ.luna.color);
  moon.intensity = LUZ.luna.intensidad;
  setDir(moon, LUZ.luna.desde, H);
  moon.castShadow = true;
  const sc = moon.shadow.camera;
  sc.left = sc.bottom = -3 * H;
  sc.right = sc.top = 3 * H;
  sc.near = 0.5 * H;
  sc.far = 16 * H;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.01 * H;
  scene.add(moon);

  if (lights) {
    lights.key.color.setHex(LUZ.frente.color);
    lights.key.intensity = LUZ.frente.intensidad;
    setDir(lights.key, LUZ.frente.desde, H);
    lights.rim.color.setHex(LUZ.contorno.color);
    lights.rim.intensity = LUZ.contorno.intensidad;
    setDir(lights.rim, LUZ.contorno.desde, H);
  }
  const coldRim = new THREE.DirectionalLight(LUZ.contornoFrio.color, LUZ.contornoFrio.intensidad);
  setDir(coldRim, LUZ.contornoFrio.desde, H);
  scene.add(coldRim);

  // Luz cálida de la casa sobre la nieve y la espalda de Cloudio
  for (const l of LUZ.casa) {
    const light = new THREE.PointLight(LUZ.colorCasa, l.intensidad * H * H, l.alcance * H, 2);
    light.position.set(l.pos[0] * H, floorY + l.pos[1] * H, l.pos[2] * H);
    scene.add(light);
  }

  model?.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
}

function createBook(H, floorY, camera) {
  const cover = new THREE.TextureLoader().load(LIBRO.portada);
  cover.colorSpace = THREE.SRGBColorSpace;
  cover.anisotropy = 8;
  const pages = canvasTexture(16, 128, (g, w, h) => {
    g.fillStyle = '#f3ecdb';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      g.fillStyle = `rgba(150,130,100,${0.08 + Math.random() * 0.12})`;
      g.fillRect(0, y, w, 1);
    }
  });
  const coverMat = new THREE.MeshStandardMaterial({ map: cover, roughness: 0.5, emissive: 0xffffff, emissiveMap: cover, emissiveIntensity: 0.12 });
  const pageMat = new THREE.MeshStandardMaterial({ map: pages, roughness: 0.9 });
  const spineMat = new THREE.MeshStandardMaterial({ color: 0x9c1f1f, roughness: 0.55 });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x7a2a12, roughness: 0.6 });
  const w = LIBRO.ancho * H, h = LIBRO.alto * H, d = LIBRO.grosor * H;
  // Caras de la caja: +x, −x, +y, −y, +z (portada), −z
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [pageMat, spineMat, pageMat, pageMat, coverMat, backMat]);
  mesh.castShadow = true;
  mesh.name = 'libro-novena';
  const group = new THREE.Group();
  group.add(mesh);
  group.position.set(LIBRO.pos[0] * H, floorY + h / 2 + LIBRO.pos[1] * H, LIBRO.pos[2] * H);
  group.rotation.set(LIBRO.inclinacion, LIBRO.giro, 0);
  // Brillo cálido que lo destaca en la noche
  const glow = new THREE.PointLight(0xffd27a, 0.35 * H * H, 1.2 * H, 2);
  glow.position.set(0, 0, 0.45 * H);
  group.add(glow);

  let hover = false, k = 0;
  return {
    object: group,
    mesh,
    setHover(v) {
      hover = v;
    },
    update(dt, time) {
      k += ((hover ? 1 : 0) - k) * Math.min(1, dt * 10);
      // Hacia la esquina derecha según lo que se ve de la escena; si no cabe junto a Cloudio, más chico
      let s = 1, x = LIBRO.pos[0] * H;
      if (camera) {
        const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - group.position.z) * camera.aspect;
        const bw = (w / 2) * Math.cos(LIBRO.giro) + d;
        s = THREE.MathUtils.clamp((halfW * 0.96 - LIBRO.libre * H) / (2 * bw), 0.4, 1);
        x = Math.max(LIBRO.libre * H + bw * s, Math.min(halfW * LIBRO.esquina, halfW * 0.96 - bw * s, LIBRO.lejos * H));
      }
      group.position.x = x;
      group.position.y = floorY + (s * h) / 2 + LIBRO.pos[1] * H + Math.sin(time * 1.6) * LIBRO.flotar * H + k * 0.02 * H;
      group.rotation.y = LIBRO.giro + Math.sin(time * 0.7) * 0.06 - k * 0.15;
      group.scale.setScalar(s * (1 + k * 0.08));
      coverMat.emissiveIntensity = 0.12 + k * 0.3 + 0.05 * Math.sin(time * 2.4);
      glow.intensity = (0.35 + k * 0.4) * H * H;
    },
  };
}

// Los .glb van comprimidos (tools/optimizar-modelos.mjs): geometría con meshopt y texturas WebP
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
function loadGlb(url) {
  return new Promise((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject));
}

async function createHouse(scene, H, floorY) {
  const gltf = await loadGlb(CASA_URL);
  const house = gltf.scene;
  house.rotation.y = CASA.rotationY;
  house.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(house);
  const s = (CASA.height * H) / (box.max.y - box.min.y);
  house.scale.multiplyScalar(s);
  house.updateMatrixWorld(true);
  box.setFromObject(house);
  const center = box.getCenter(new THREE.Vector3());
  house.position.x += CASA.x * H - center.x;
  house.position.z += CASA.z * H - box.max.z;
  house.position.y += floorY - box.min.y - CASA.groundLift * (box.max.y - box.min.y);
  // Copias livianas de los árboles (extras.soloBosque): no se dibujan en la casa, las usa el bosque
  house.updateMatrixWorld(true);
  const bosque = [];
  house.traverse((o) => o.userData?.soloBosque && bosque.push(o));
  for (const o of bosque) {
    o.matrixWorld.decompose(o.position, o.quaternion, o.scale); // queda donde estaba, ya sin padre
    o.removeFromParent();
    o.updateMatrixWorld(true);
  }
  house.userData.bosque = bosque.filter((o) => o.isMesh);
  const materials = new Set();
  house.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    for (const m of [].concat(o.material)) materials.add(m);
  });
  for (const m of materials) { // varias piezas comparten material: se ajusta una sola vez
    if (m.map) m.map.anisotropy = 8;
    if (m.emissiveMap) m.emissiveIntensity *= LUZ.brilloCasa; // ventanas, faroles y bombillos
  }
  // El suelo de nieve de la casa usa la misma nieve del piso
  house.traverse((o) => {
    if (!o.isMesh || !NIEVE_TEX.casa.some((n) => o.name.startsWith(n))) return;
    worldTopUv(o, H);
    o.material = snowMaterial();
  });
  scene.add(house);
  return house;
}

// Bosque: copias (instancias) de los árboles de la casa repartidas detrás, sobre las lomas
function createForest(scene, house, H, floorY) {
  house.updateMatrixWorld(true);
  const trees = [], snows = [];
  // Con las copias livianas (si la casa las trae) el bosque pesa una fracción
  const fuente = house.userData.bosque?.length ? house.userData.bosque : [];
  if (fuente.length) fuente.forEach((o) => (o.material.name === 'tree' ? trees : o.material.name === 'snow_tree' ? snows : []).push(o));
  else house.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === 'tree') trees.push(o);
    else if (o.material.name === 'snow_tree') snows.push(o);
  });
  if (!trees.length) return;
  // Cada árbol con la nieve que tiene encima (la que cae dentro de su caja)
  const kinds = trees.map((tree) => {
    const box = new THREE.Box3().setFromObject(tree);
    const parts = [tree, ...snows.filter((sn) => box.containsPoint(new THREE.Box3().setFromObject(sn).getCenter(new THREE.Vector3())))];
    const base = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    return { parts, base, height: box.max.y - box.min.y };
  });

  let seed = BOSQUE.semilla; // azar con semilla: el bosque queda igual cada vez que se abre
  const rand = (a, b) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
  const placements = kinds.map(() => []);
  const casa = new THREE.Vector3(CASA.x * H, 0, CASA.z * H - 1.2 * H);
  for (let i = 0, tries = 0; i < BOSQUE.cantidad && tries < BOSQUE.cantidad * 20; tries++) {
    const z = -rand(BOSQUE.zona.zCerca, BOSQUE.zona.zLejos) * H;
    const x = rand(-BOSQUE.zona.x, BOSQUE.zona.x) * H * (0.35 + 0.65 * (-z / (BOSQUE.zona.zLejos * H)));
    if (Math.hypot(x - casa.x, z - casa.z) < BOSQUE.libreCasa * H) continue;
    if (Math.abs(x) < 1.6 * H && z > -6 * H) continue; // que no tape la casa
    placements[i % kinds.length].push({ x, z, y: floorY + groundHeight(x, z, H) - 0.02 * H, s: rand(...BOSQUE.escala), r: rand(0, Math.PI * 2) });
    i++;
  }

  const forest = new THREE.Group();
  const m = new THREE.Matrix4(), toBase = new THREE.Matrix4(), place = new THREE.Matrix4(), q = new THREE.Quaternion();
  kinds.forEach((kind, k) => {
    const list = placements[k];
    if (!list.length) return;
    toBase.makeTranslation(-kind.base.x, -kind.base.y, -kind.base.z);
    for (const part of kind.parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach((p, j) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.r);
        place.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
        m.copy(place).multiply(toBase).multiply(part.matrixWorld);
        inst.setMatrixAt(j, m);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      forest.add(inst);
    }
  });
  scene.add(forest);
  return forest;
}

// Arriba de la cabeza y su ancho, medidos en los vértices de la pose actual (coordenadas del pivot)
function measureHead(model, pivot, modelBox, band) {
  const H = modelBox.max.y - modelBox.min.y;
  const top = modelBox.max.y;
  const v = new THREE.Vector3();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const count = o.geometry.attributes.position.count;
    for (let i = 0; i < count; i += 3) {
      pivot.worldToLocal(o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld));
      if (v.y < top - band * H) continue;
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
      minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
    }
  });
  if (!Number.isFinite(minX)) return { top, width: 0.25 * H, x: 0, z: 0 };
  return { top, width: maxX - minX, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
}

async function loadAccesorios() {
  try {
    const res = await fetch(ACCESORIOS_URL);
    if (!res.ok) throw new Error(`${ACCESORIOS_URL} respondió ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Sin accesorios.json, el gorro y la taza se colocan solos:', err);
    return null;
  }
}

// Accesorio exportado desde Blender (ya acomodado, en el espacio del GLB de Cloudio en el instante
// acc.tiempo de acc.clip). Cloudio se pone en ese mismo instante, el accesorio se agrega tal cual y
// se pega a su hueso. El grupo queda con el origen en el centro del accesorio (para que la taza
// aparezca y desaparezca creciendo desde su centro).
async function loadFromBlender(info, acc, { model, samplePose }) {
  const bone = model.getObjectByName(info.hueso);
  if (!bone) throw new Error(`No existe el hueso ${info.hueso}`);
  const inner = (await loadGlb(info.archivo)).scene;
  inner.updateMatrixWorld(true);
  const center = new THREE.Box3().setFromObject(inner).getCenter(new THREE.Vector3());
  const obj = new THREE.Group();
  obj.position.copy(center);
  inner.position.sub(center);
  obj.add(inner);
  obj.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = true;
    }
  });
  samplePose(acc.tiempo, () => {
    model.add(obj);
    model.updateMatrixWorld(true);
    bone.attach(obj);
  }, acc.clip);
  return obj;
}

async function createHat({ model, pivot, modelBox, headBone, acc, samplePose }) {
  if (acc?.gorro && samplePose) return loadFromBlender(acc.gorro, acc, { model, samplePose });
  // Respaldo sin accesorios.json: se mide la cabeza y se pone encima
  const gltf = await loadGlb(GORRO_URL);
  const hat = new THREE.Group();
  const inner = gltf.scene;
  hat.add(inner);
  hat.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });

  // Centrar el gorro: base del ala en el origen
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);

  const head = measureHead(model, pivot, modelBox, GORRO.band);
  const s = (head.width * GORRO.width) / Math.max(size.x, size.z);
  hat.scale.setScalar(s);
  hat.rotation.z = GORRO.tilt;
  hat.position.set(head.x, head.top - size.y * s * GORRO.sink, head.z + GORRO.forward * head.width);
  hat.traverse((o) => {
    if (o.isMesh) o.frustumCulled = false;
  });

  pivot.add(hat);
  pivot.updateMatrixWorld(true);
  // Desde aquí sigue a la cabeza en todas las animaciones, sin moverse de donde quedó
  if (headBone) headBone.attach(hat);
  return hat;
}

// La taza se ubica con Cloudio en la pose de Drinking (samplePose) y queda pegada a la mano
async function createMug({ model, pivot, H, handBone, headBone, samplePose, acc }) {
  let mug;
  if (acc?.taza) {
    mug = await loadFromBlender(acc.taza, acc, { model, samplePose });
  } else {
    const inner = (await loadGlb(TAZA_URL)).scene;
    mug = new THREE.Group();
    mug.add(inner);
    mug.traverse((o) => {
      if (o.isMesh) o.frustumCulled = false;
    });
    placeMugAuto(mug, inner, { pivot, H, handBone, samplePose });
  }

  // Eje "arriba" de la taza (en sus propias coordenadas) cuando está derecha en la mano
  const baseQ = mug.quaternion.clone();
  const mugUp = new THREE.Vector3();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const up = new THREE.Vector3(), cur = new THREE.Vector3(), pa = new THREE.Vector3(), pb = new THREE.Vector3();
  samplePose(acc?.tiempo ?? TAZA.holdTime, () => {
    model.updateMatrixWorld(true);
    mug.getWorldQuaternion(qa);
    model.getWorldQuaternion(qb);
    mugUp.set(0, 1, 0).applyQuaternion(qb).applyQuaternion(qa.invert());
  }, acc?.clip);

  // La deja derecha salvo cerca de la boca, donde la animación la inclina para beber
  function keepUpright() {
    mug.quaternion.copy(baseQ);
    mug.updateMatrixWorld(true);
    mug.getWorldQuaternion(qa);
    cur.copy(mugUp).applyQuaternion(qa);
    model.getWorldQuaternion(qb);
    up.set(0, 1, 0).applyQuaternion(qb);
    let sip = 1;
    if (headBone) {
      mug.getWorldPosition(pa);
      headBone.getWorldPosition(pb);
      sip = THREE.MathUtils.smoothstep((pa.y - pb.y) / H, TAZA.sorbo[0], TAZA.sorbo[1]);
    }
    const target = up.lerp(cur, sip).normalize();
    qb.setFromUnitVectors(cur, target).multiply(qa); // giro que la endereza, aplicado en el mundo
    handBone.getWorldQuaternion(qa);
    mug.quaternion.copy(qa.invert().multiply(qb));
    return sip;
  }

  const foam = splitFoam(mug);
  let drunk = 0;
  const full = mug.scale.clone();
  let shown = 0;
  mug.visible = false;
  return {
    update(dt, visible) {
      shown += ((visible ? 1 : 0) - shown) * Math.min(1, dt * TAZA.pop);
      if (!visible && shown < 0.01) shown = 0;
      mug.visible = shown > 0;
      mug.scale.copy(full).multiplyScalar(shown);
      if (!mug.visible) {
        // taza nueva la próxima vez: vuelve con espuma
        if (drunk) foam?.set(true);
        drunk = 0;
        return;
      }
      const sip = keepUpright();
      if (foam && drunk < TAZA.espuma.trago && sip > 0.9) {
        drunk += dt;
        if (drunk >= TAZA.espuma.trago) foam.set(false);
      }
    },
  };
}

// Separa la espuma de la malla de la taza: guarda los dos índices (con y sin espuma) y agrega la
// superficie de chocolate que se ve cuando ya no hay espuma. set(true/false) cambia entre los dos.
function splitFoam(mug) {
  let mesh = null;
  mug.traverse((o) => {
    if (o.isMesh && !mesh) mesh = o;
  });
  const g = mesh?.geometry, img = mesh?.material?.map?.image;
  if (!g?.index || !g.attributes.uv || !img) return null;
  const E = TAZA.espuma;
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
  const flipY = mesh.material.map.flipY;
  const pos = g.attributes.position, uv = g.attributes.uv, idx = g.index.array;
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const minY = Math.min(pos.getY(a), pos.getY(b), pos.getY(c));
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    let isFoam = minY > E.sobre;
    if (!isFoam && cy > E.borde) {
      let u = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3, v = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
      u -= Math.floor(u);
      v -= Math.floor(v);
      if (flipY) v = 1 - v;
      const x = Math.min(cv.width - 1, Math.floor(u * cv.width)), y = Math.min(cv.height - 1, Math.floor(v * cv.height));
      const k = (y * cv.width + x) * 4;
      isFoam = (px[k] + px[k + 1] + px[k + 2]) / 3 > E.brillo;
    }
    if (!isFoam) keep.push(a, b, c);
  }
  const conFoam = g.index;
  const sinFoam = new THREE.BufferAttribute(new (idx.constructor)(keep), 1);
  const ch = E.chocolate;
  const choco = new THREE.Mesh(
    new THREE.CircleGeometry(ch.radio, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.35, metalness: 0 }),
  );
  choco.position.set(ch.centro[0], ch.y, ch.centro[1]);
  choco.visible = false;
  choco.frustumCulled = false;
  mesh.add(choco);
  return {
    set(on) {
      g.setIndex(on ? conFoam : sinFoam);
      choco.visible = !on;
    },
  };
}

// Respaldo si no hay accesorios.json: entre la muñeca y los nudillos, derecha
function placeMugAuto(mug, inner, { pivot, H, handBone, samplePose }) {
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x, -c.y, -c.z); // centro de la taza en el origen
  inner.rotation.y = TAZA.turn;
  const s = (TAZA.height * H) / size.y;

  const middle = handBone.children.find((b) => /Middle1$/.test(b.name)) ?? handBone.children[0];
  samplePose(TAZA.holdTime, () => {
    // En coordenadas del pivot: entre la muñeca y los nudillos, derecha
    const a = pivot.worldToLocal(handBone.getWorldPosition(new THREE.Vector3()));
    const b = pivot.worldToLocal(middle.getWorldPosition(new THREE.Vector3()));
    mug.position.copy(a).lerp(b, 0.6).add(new THREE.Vector3(...TAZA.offset).multiplyScalar(H));
    mug.scale.setScalar(s);
    pivot.add(mug);
    pivot.updateMatrixWorld(true);
    handBone.attach(mug);
  });
}

// scene: escena; pivot: grupo que gira a Cloudio; model: gltf.scene de Cloudio;
// modelBox: caja de Cloudio en coordenadas del pivot; floorY: altura del piso; cameraZ: dónde está la cámara
// handBone, samplePose(t, fn) e isDrinking() son para la taza de chocolate
export function createNavidad({ scene, renderer, bloomPass, pivot, model, modelBox, floorY, cameraZ, camera, headBone, handBone, samplePose, isDrinking, lights }) {
  const H = modelBox.max.y - modelBox.min.y;

  scene.background = skyTexture();
  scene.fog = new THREE.Fog(HORIZONTE, 5 * H, 30 * H);
  setupLighting({ scene, renderer, bloomPass, lights, H, floorY, model });

  const stars = createStars(H);
  scene.add(stars.object);
  const sparkles = createSparkles(H, floorY);
  scene.add(sparkles.object);
  const book = createBook(H, floorY, camera);
  scene.add(book.object);

  const ground = createGround(H, floorY);
  scene.add(ground);

  const snow = createSnowfall(H, floorY, cameraZ);
  scene.add(snow.group);

  let mug = null;
  let houseTop = null;
  const ready = Promise.allSettled([
    createHouse(scene, H, floorY).then((house) => {
      // Punta del techo (para que la cámara la deje a la vista)
      const box = new THREE.Box3().setFromObject(house);
      houseTop = { y: box.max.y, z: (box.min.z + box.max.z) / 2 };
      createForest(scene, house, H, floorY);
    }),
    loadAccesorios().then((acc) => Promise.all([
      createHat({ model, pivot, modelBox, headBone, acc, samplePose }),
      handBone && samplePose ? createMug({ model, pivot, H, handBone, headBone, samplePose, acc }).then((m) => (mug = m)) : null,
    ])),
  ]).then((results) => {
    for (const r of results) if (r.status === 'rejected') console.error('Navidad: no se pudo cargar', r.reason);
  });

  function update(dt, time) {
    dt = Math.min(dt, 0.1);
    snow.update(dt, time);
    stars.update(time);
    sparkles.update(time);
    book.update(dt, time);
    mug?.update(dt, isDrinking?.() ?? false);
  }

  return { update, ready, book: book.mesh, setBookHover: book.setHover, houseTop: () => houseTop };
}
