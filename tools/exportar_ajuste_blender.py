# Lleva a la web el ajuste de pose hecho en Blender (capa "<animación>_ajuste", ver preparar_ajuste_blender.py).
# Uso: en Blender, pestaña Scripting, abrir este archivo y Run. Escribe tools/ajustes/<animación>.json y
# vuelve a generar modelos final/CloudioLipsync.glb (corre node animaciones-novena.mjs). Luego recarga la web.
#
# Cómo funciona: en cada frame compara la pose con el ajuste y sin él, y guarda el giro de cada hueso
# en el mundo (en ejes del GLB). El generador aplica esos giros sobre la animación de Mixamo.
import bpy, json, os, re, shutil, subprocess
from mathutils import Matrix

TOOLS = os.path.normpath(os.path.join(os.path.dirname(bpy.data.filepath), '..', 'tools'))
MIN_GRADOS = 0.05  # huesos que giran menos que esto no se guardan

scene = bpy.context.scene
arm = bpy.data.objects['Armature']
ad = arm.animation_data
adj = ad.action
assert adj and adj.name.endswith('_ajuste'), 'La acción activa debe ser la capa de ajuste (corre preparar_ajuste_blender.py)'
name = adj.name[: -len('_ajuste')]
base = bpy.data.actions[name]
start, end = int(base.frame_range[0]), int(base.frame_range[1])
fps = scene.render.fps / scene.render.fps_base

# Huesos con llaves en la capa y todos los que cuelgan de ellos
paths = []
for layer in adj.layers:
    for strip in layer.strips:
        for cb in strip.channelbags:
            paths += [fc.data_path for fc in cb.fcurves]
keyed = {m.group(1) for p in paths if (m := re.match(r'pose\.bones\["([^"]+)"\]', p))}
bones = []
for b in keyed:
    pb = arm.pose.bones.get(b)
    if pb:
        bones += [pb] + list(pb.children_recursive)
bones = list({pb.name: pb for pb in bones}.values())

C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # ejes del GLB (Y arriba) -> Blender (Z arriba)
Ci = C.inverted()

def world_q(pb):
    return (arm.matrix_world @ pb.matrix).to_3x3().normalized().to_quaternion()

frame0, infl0 = scene.frame_current, ad.action_influence
samples = {pb.name: [] for pb in bones}
worst = {pb.name: 0.0 for pb in bones}
for f in range(start, end + 1):
    poses = []
    for infl in (0.0, 1.0):
        ad.action_influence = infl
        scene.frame_set(f)
        poses.append({pb.name: world_q(pb) for pb in bones})
    total = {b: poses[1][b] @ poses[0][b].inverted() for b in poses[0]}
    for pb in bones:
        R = total[pb.name]
        if pb.parent and pb.parent.name in total:  # giro propio, sin el que ya trae del padre
            R = total[pb.parent.name].inverted() @ R
        worst[pb.name] = max(worst[pb.name], abs(R.angle))
        q = (Ci @ R.to_matrix() @ C).to_quaternion()
        samples[pb.name].append([round((f - start) / fps, 4), *(round(v, 6) for v in (q.x, q.y, q.z, q.w))])
ad.action_influence = infl0
scene.frame_set(frame0)

import math
huesos = {b.replace('mixamorig:', ''): s for b, s in samples.items() if math.degrees(worst[b]) >= MIN_GRADOS}
os.makedirs(os.path.join(TOOLS, 'ajustes'), exist_ok=True)
out = os.path.join(TOOLS, 'ajustes', f'{name}.json')
with open(out, 'w', encoding='utf-8') as fh:
    json.dump({'animacion': name, 'huesos': huesos}, fh)
print('Ajuste guardado en', out, '· huesos:', ', '.join(f'{b} {math.degrees(worst["mixamorig:" + b]):.1f}°' for b in huesos) or 'ninguno')

# Regenerar el GLB de la web
node = shutil.which('node')
if node:
    r = subprocess.run([node, 'animaciones-novena.mjs'], cwd=TOOLS, capture_output=True, text=True, encoding='utf-8')
    print(r.stdout[-1500:], r.stderr[-1500:])
    ok = r.returncode == 0
else:
    ok = False
    print('No se encontró node: corre "node animaciones-novena.mjs" en la carpeta tools')
result = {'archivo': out, 'huesos': {b: round(math.degrees(worst['mixamorig:' + b]), 2) for b in huesos}, 'glb_regenerado': ok}
