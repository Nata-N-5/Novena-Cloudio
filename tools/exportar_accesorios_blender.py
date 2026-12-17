# Exporta el gorro y la taza tal como se ven en Blender, para que la web los ponga igual.
# Uso: abrir blender/cloudio_gorro_taza.blend, dejar la línea de tiempo en el frame donde los
# acomodaste (Drinking, frame 24), pestaña Scripting, abrir este archivo y darle Run.
#
# Escribe en Assets/navidad/:
#   gorro_cloudio.glb y taza_cloudio.glb: copias de las piezas, ya acomodadas, en el espacio del GLB
#     de Cloudio en ese instante (sirve aunque hayas movido o editado las piezas de adentro).
#   accesorios.json: animación y segundo de esa pose, y a qué hueso va pegado cada accesorio.
# La web pone a Cloudio en ese mismo instante, carga los GLB en su lugar y los pega al hueso,
# así siguen igual en todas las animaciones.
import bpy, json, os

ACCESORIOS = {'gorro': 'Gorro', 'taza': 'Taza'}  # clave -> objeto control (pegado al hueso)
CARPETA = os.path.normpath(os.path.join(os.path.dirname(bpy.data.filepath), '..', 'Assets', 'navidad'))

scene = bpy.context.scene
arm = bpy.data.objects['Armature']
action = arm.animation_data.action
if action.name.endswith('_ajuste'):  # con la capa de ajuste activa, la animación es la de abajo (NLA)
    action = bpy.data.actions[action.name[: -len('_ajuste')]]
scene.frame_set(scene.frame_current)
bpy.context.view_layer.update()

data = {'clip': action.name, 'tiempo': (scene.frame_current - action.frame_range[0]) / scene.render.fps}
prev_active = bpy.context.view_layer.objects.active
prev_sel = list(bpy.context.selected_objects)
if bpy.context.mode != 'OBJECT':
    bpy.ops.object.mode_set(mode='OBJECT')

for key, name in ACCESORIOS.items():
    ctrl = bpy.data.objects[name]
    meshes = [o for o in ctrl.children_recursive if o.type == 'MESH' and o.visible_get()]
    # Copias sueltas (sin padre) con la posición de mundo de este frame
    copies = []
    for o in meshes:
        c = o.copy()
        c.data = o.data.copy()
        c.parent = None
        c.matrix_world = o.matrix_world.copy()
        c.modifiers.clear()
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    bpy.ops.object.select_all(action='DESELECT')
    for c in copies:
        c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    path = os.path.join(CARPETA, f'{key}_cloudio.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True,
                              export_animations=False, export_skins=False, export_morph=False,
                              export_image_format='AUTO')
    for c in copies:
        mesh = c.data
        bpy.data.objects.remove(c, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    data[key] = {'archivo': f'Assets/navidad/{key}_cloudio.glb', 'hueso': ctrl.parent_bone.replace(':', '')}

with open(os.path.join(CARPETA, 'accesorios.json'), 'w', encoding='utf-8') as f:
    json.dump(data, f, indent=2)

bpy.ops.object.select_all(action='DESELECT')
for o in prev_sel:
    o.select_set(True)
bpy.context.view_layer.objects.active = prev_active
print('Escrito', CARPETA)
result = {'carpeta': CARPETA, **{k: v for k, v in data.items()}}
