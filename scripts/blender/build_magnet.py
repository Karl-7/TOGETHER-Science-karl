# Builds the bar magnet used by the live magnet lab (experience magnets-3d).
# From the TOGETHER-Science teammates' pitch-video branch (6edd4a8); only the output path differs.
#   blender -b --python scripts/blender/build_magnet.py -- [--preview out.png]
# Writes apps/web/src/experiences/magnets-3d/magnet.glb. The bar lies along X, north pole at +X, 60 x 15 x 15 mm,
# the same size the physics in apps/web/src/experiences/magnets-3d/physics.ts assumes.
import math
import os
import sys

import bmesh
import bpy

L, W = 0.06, 0.015
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "apps", "web", "src", "experiences", "magnets-3d", "magnet.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, metallic, rough, coat=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if coat and "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.08
    if emit:
        b.inputs["Emission Color"].default_value = (*emit[0], 1)
        b.inputs["Emission Strength"].default_value = emit[1]
    return m


# linear colour values of the openlab orange and blue
NORTH = material("North", (0.82, 0.10, 0.008), 0.55, 0.28, coat=1.0)
SOUTH = material("South", (0.018, 0.06, 0.66), 0.55, 0.28, coat=1.0)
STEEL = material("Steel", (0.72, 0.74, 0.78), 1.0, 0.22)
MARK = material("Mark", (0.95, 0.95, 0.95), 0.0, 0.4, emit=((1, 1, 1), 1.6))


def finish(obj, bevel, segments=4):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = bevel
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.harden_normals = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    wn = obj.modifiers.new("Normals", "WEIGHTED_NORMAL")
    wn.keep_sharp = True
    bpy.ops.object.modifier_apply(modifier=wn.name)
    obj.select_set(False)


def box(name, size, loc=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    scene.collection.objects.link(obj)
    return obj


# the bar: one block cut in two at the middle, a colour for each half
bar = box("Bar", (L, W, W))
bm = bmesh.new()
bm.from_mesh(bar.data)
bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0), plane_no=(1, 0, 0))
bar.data.materials.append(NORTH)
bar.data.materials.append(SOUTH)
for f in bm.faces:
    f.material_index = 0 if f.calc_center_median().x > 0 else 1
bm.to_mesh(bar.data)
bm.free()
finish(bar, 0.0014)

# a polished steel band round the middle and a thin cap on each pole face
band = box("Band", (0.0034, W + 0.0007, W + 0.0007))
band.data.materials.append(STEEL)
finish(band, 0.0005, 3)
parts = [bar, band]
for sx in (1, -1):
    cap = box("Cap", (0.0012, W - 0.004, W - 0.004), (sx * (L / 2 + 0.0002), 0, 0))
    cap.data.materials.append(STEEL)
    finish(cap, 0.0004, 2)
    parts.append(cap)


def letter(ch, x, face):
    cu = bpy.data.curves.new("Letter", "FONT")
    cu.body = ch
    cu.size = 0.0125
    cu.extrude = 0.00035
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    obj = bpy.data.objects.new("Letter", cu)
    scene.collection.objects.link(obj)
    if face == "top":
        obj.location = (x, 0, W / 2)
    elif face == "front":  # the side that faces the viewer
        obj.location = (x, -W / 2, 0)
        obj.rotation_euler = (math.radians(90), 0, 0)
    else:  # the far side, seen once the magnet is turned round
        obj.location = (x, W / 2, 0)
        obj.rotation_euler = (math.radians(90), 0, math.radians(180))
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj.select_set(False)
    obj.data.materials.append(MARK)
    return obj


for face in ("top", "front", "back"):
    parts.append(letter("N", L / 4 + 0.001, face))
    parts.append(letter("S", -L / 4 - 0.001, face))

for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = bar
bpy.ops.object.join()
bar.name = "Magnet"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
tris = sum(len(p.vertices) - 2 for p in bar.data.polygons)
print(f"magnet.glb written: {tris} triangles, {os.path.getsize(OUT) / 1024:.0f} kB")

# optional still, to check the model by eye
args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if "--preview" in args:
    png = os.path.abspath(args[args.index("--preview") + 1])
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.03, 0.07, 1)
    scene.world = world
    floor = box("Floor", (1, 1, 0.001), (0, 0, -W / 2 - 0.0005))
    floor.data.materials.append(material("Floor", (0.01, 0.015, 0.04), 0.0, 0.25))
    for loc, power, col in (((0.08, -0.1, 0.12), 6, (1, 0.9, 0.8)), ((-0.1, -0.05, 0.08), 4, (0.6, 0.7, 1)), ((0, 0.1, 0.1), 5, (1, 1, 1))):
        light = bpy.data.lights.new("Key", "AREA")
        light.energy = power
        light.size = 0.08
        light.color = col
        lo = bpy.data.objects.new("Key", light)
        lo.location = loc
        lo.rotation_euler = (math.atan2(math.hypot(loc[0], loc[1]), loc[2]), 0, math.atan2(loc[0], -loc[1]))
        scene.collection.objects.link(lo)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 70
    cam.location = (0.07, -0.16, 0.09)
    scene.collection.objects.link(cam)
    track = cam.constraints.new("TRACK_TO")
    track.target = bar
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.render.resolution_x, scene.render.resolution_y = 1200, 675
    scene.render.filepath = png
    bpy.ops.render.render(write_still=True)
    print("preview written:", png)
