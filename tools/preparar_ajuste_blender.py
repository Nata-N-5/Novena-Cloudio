# Prepara en Blender una capa para ajustar a mano una animación (por defecto Drinking) sin tocarla.
# Uso: en blender/cloudio_gorro_taza.blend, pestaña Scripting, abrir este archivo y Run (una sola vez).
#
# La animación queda abajo, en el NLA (pista "Base"), y encima queda la acción "<animación>_ajuste" en
# modo Combinar: lo que gires en Pose Mode se SUMA a la animación. Ya trae llaves "en cero" (sin cambio)
# antes, en el medio y después del sorbo, así el ajuste entra y sale suave.
# Después de ajustar, corre tools/exportar_ajuste_blender.py para llevarlo a la web.
import bpy

ANIMACION = 'Drinking'
HUESOS = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'Spine2', 'Neck', 'Head']
LLAVES = [48, 103, 140]  # frames: antes del sorbo, el sorbo, después

arm = bpy.data.objects['Armature']
ad = arm.animation_data or arm.animation_data_create()
base = bpy.data.actions[ANIMACION]
name = ANIMACION + '_ajuste'

# Animación base en el NLA
track = ad.nla_tracks.get('Base') or ad.nla_tracks.new()
track.name = 'Base'
for s in list(track.strips):
    track.strips.remove(s)
strip = track.strips.new(ANIMACION, int(base.frame_range[0]), base)
if hasattr(strip, 'action_slot') and strip.action_slot is None and len(base.slots):
    strip.action_slot = base.slots[0]

# Capa de ajuste encima, sumando
adj = bpy.data.actions.get(name) or bpy.data.actions.new(name)
adj.use_fake_user = True
ad.action = adj
if hasattr(ad, 'action_slot') and ad.action_slot is None:
    slot = adj.slots[0] if len(adj.slots) else adj.slots.new(id_type='OBJECT', name=arm.name)
    ad.action_slot = slot
ad.action_blend_type = 'COMBINE'
ad.action_influence = 1.0
ad.action_extrapolation = 'HOLD'

for b in HUESOS:
    pb = arm.pose.bones.get('mixamorig:' + b)
    if not pb:
        continue
    pb.rotation_mode = 'QUATERNION'
    path = f'pose.bones["{pb.name}"].rotation_quaternion'
    for i, v in enumerate((1.0, 0.0, 0.0, 0.0)):
        fc = adj.fcurve_ensure_for_datablock(arm, path, index=i, group_name=pb.name)
        if len(fc.keyframe_points):
            continue  # ya tenía llaves (ajuste hecho antes): no se pisan
        for f in LLAVES:
            fc.keyframe_points.insert(f, v)
        fc.update()

bpy.context.scene.frame_set(LLAVES[1])
result = {'capa': adj.name, 'base': base.name, 'huesos': HUESOS, 'llaves': LLAVES}
