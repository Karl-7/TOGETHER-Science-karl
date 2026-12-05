# Builds the glassware used by the live pour lab (experience pour-3d).
# From the TOGETHER-Science teammates' pitch-video branch (6edd4a8); only the output path differs.
#   blender -b --python scripts/blender/build_glassware.py -- [--preview out.png]
# Writes apps/web/src/experiences/pour-3d/glassware.glb with four objects:
#   Vial, VialLiquid    the vial you tilt, standing on its base, axis up
#   Flask, FlaskLiquid  the flask you pour into, standing on the table
# The liquid objects fill the inside of the glass; the page cuts them off at the liquid level.
# Sizes are in centimetres here and must match apps/web/src/experiences/pour-3d/pourPhysics.ts.
import math
import os
import sys

import bmesh
import bpy

CM = 0.01
SEG = 96
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "apps", "web", "src", "experiences", "pour-3d", "glassware.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def arc(cx, cz, r, a0, a1, n=8):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def lathe(name, profile, mat):
    """Spin a closed profile of (radius, height) points round the axis. It must start and end on the axis."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z * CM))])
        else:
            rings.append([bm.verts.new((r * CM * math.cos(2 * math.pi * k / SEG), r * CM * math.sin(2 * math.pi * k / SEG), z * CM)) for k in range(SEG)])
    for a, b in zip(rings, rings[1:]):
        for k in range(SEG):
            j = (k + 1) % SEG
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[j], b[k]))
            elif len(b) == 1:
                bm.faces.new((a[k], a[j], b[0]))
            else:
                bm.faces.new((a[k], a[j], b[j], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def marks(obj, mat, radius_at, heights, long_every=5):
    """Printed scale lines on the side that faces the viewer (-Y in Blender, +Z in the page)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    slot = len(obj.data.materials)
    for i, z in enumerate(heights):
        half = 26 if i % long_every == long_every - 1 else 13
        n = 12
        lo, hi = [], []
        for k in range(n + 1):
            a = math.radians(-90 - half + 2 * half * k / n)
            for row, dz in ((lo, -0.02), (hi, 0.02)):
                r = (radius_at(z + dz) + 0.006) * CM
                row.append(bm.verts.new((r * math.cos(a), r * math.sin(a), (z + dz) * CM)))
        for k in range(n):
            f = bm.faces.new((lo[k], lo[k + 1], hi[k + 1], hi[k]))
            f.material_index = slot
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.materials.append(mat)


def material(name, color, rough=0.05, transmission=0.0, alpha=1.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["IOR"].default_value = 1.47
    b.inputs["Transmission Weight"].default_value = transmission
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


GLASS = material("Glass", (0.92, 0.96, 1.0), 0.03, transmission=1.0)
MARK = material("Mark", (1, 1, 1), 0.5, emit=1.0)
LIQ_A = material("LiquidA", (1.0, 0.3, 0.02), 0.05, transmission=0.5, emit=1.4)
LIQ_B = material("LiquidB", (0.03, 0.12, 1.0), 0.05, transmission=0.5, emit=1.4)

# ---- the vial: 9 cm tall, 1.4 cm inside radius, a small flared lip to pour from
V_RO, V_RI, V_H, V_FLOOR = 1.55, 1.4, 9.0, 0.2
vial_inner = arc(V_RI - 0.45, V_FLOOR + 0.45, 0.45, -90, 0) + [(V_RI, 8.3), (1.42, 8.5), (1.48, 8.72), (1.57, 8.9)]
vial = lathe(
    "Vial",
    [(0, 0)]
    + arc(V_RO - 0.55, 0.55, 0.55, -90, 0)
    + [(V_RO, 8.3), (1.57, 8.5), (1.63, 8.7), (1.71, 8.85), (1.76, 8.93), (1.76, 8.99), (1.72, 9.02), (1.66, 9.0), (1.62, 8.96)]
    + vial_inner[::-1]
    + [(0, V_FLOOR)],
    GLASS,
)
marks(vial, MARK, lambda z: V_RO, [1.5 + 0.5 * i for i in range(13)])
E = 0.012  # the liquid sits just inside the glass
vial_liquid = lathe("VialLiquid", [(0, V_FLOOR + E)] + [(r - E, z + E * 0.5) for r, z in vial_inner] + [(1.6, V_H), (0, V_H)], LIQ_A)

# ---- the flask: a wide cone with a narrow neck, 10.5 cm tall
F_NECK_Y = 7.7
# the cone wall is a straight line from the base up to the neck
cone = lambda z, r0, r1: r0 + (r1 - r0) * (z - 0.65) / (F_NECK_Y - 0.65)
flask_inner = arc(2.6, 0.65, 0.4, -90, -10) + [(cone(z, 3.0, 1.1), z) for z in (1.2, 2.5, 4.0, 5.5, 6.8, 7.4)] + [(1.1, 7.9), (1.1, 9.9), (1.14, 10.2), (1.25, 10.42)]
flask_outer = (
    [(0, 0)]
    + arc(2.75, 0.55, 0.55, -90, -10)
    + [(cone(z, 3.17, 1.26), z) for z in (1.2, 2.5, 4.0, 5.5, 6.8, 7.4)]
    + [(1.25, 7.9), (1.25, 9.9), (1.3, 10.15), (1.42, 10.36), (1.5, 10.44), (1.5, 10.5), (1.44, 10.53), (1.36, 10.5)]
)
flask = lathe("Flask", flask_outer + flask_inner[::-1] + [(0, 0.25)], GLASS)
marks(flask, MARK, lambda z: cone(z, 3.17, 1.26), [1.5 + 0.5 * i for i in range(10)])
flask_liquid = lathe("FlaskLiquid", [(0, 0.25 + E)] + [(r - E, z + E * 0.5) for r, z in flask_inner[:-2]] + [(0, 9.9)], LIQ_B)

objs = [vial, vial_liquid, flask, flask_liquid]
os.makedirs(os.path.dirname(OUT), exist_ok=True)
for o in objs:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
print(f"glassware.glb written: {tris} triangles, {os.path.getsize(OUT) / 1024:.0f} kB")

# ---- optional still: the pour, staged and rendered with real glass, to check the models by eye
args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
if "--preview" in args:
    png = os.path.abspath(args[args.index("--preview") + 1])
    from mathutils import Matrix, Vector

    PIVOT = Vector((-0.5 * CM, 0, 16 * CM))  # where the lip of the vial stays while it tilts
    TILT = math.radians(78)
    FLASK_X = 3.7 * CM
    for o in (flask, flask_liquid):
        o.location.x = FLASK_X
    lip = Vector((1.7 * CM, 0, V_H * CM))
    turn = Matrix.Rotation(TILT, 4, "Y")
    for o in (vial, vial_liquid):
        o.matrix_world = Matrix.Translation(PIVOT) @ turn @ Matrix.Translation(-lip)
    bpy.context.view_layer.update()

    def cut(obj, level):
        """Keep only the part of a liquid below a level (metres above the table) and close the top."""
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        inv = obj.matrix_world.inverted()
        co = inv @ Vector((obj.matrix_world.translation.x, 0, level))
        no = (inv.to_3x3() @ Vector((0, 0, 1))).normalized()
        res = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        bmesh.ops.edgeloop_fill(bm, edges=edges)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(obj.data)
        bm.free()

    cut(vial_liquid, PIVOT.z + 0.35 * CM)
    cut(flask_liquid, 2.3 * CM)

    # the stream: a falling arc from the lip into the mouth of the flask
    cu = bpy.data.curves.new("Stream", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    n, v, g, fall = 40, 38.0, 981.0, 13.7
    t_end = math.sqrt(2 * fall / g)
    sp.points.add(n)
    for i in range(n + 1):
        t = t_end * i / n
        speed = math.hypot(v, g * t)
        sp.points[i].co = (PIVOT.x + v * t * CM, 0, PIVOT.z - 0.5 * g * t * t * CM, 1)
        sp.points[i].radius = 0.2 * CM * math.sqrt(v / speed) * (0.6 if i == 0 else 1)
    stream = bpy.data.objects.new("Stream", cu)
    stream.data.materials.append(LIQ_A)
    scene.collection.objects.link(stream)

    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.004, 0.006, 0.016, 1)
    scene.world = world
    mesh = bpy.data.meshes.new("Table")
    mesh.from_pydata([(-2, -2, 0), (2, -2, 0), (2, 2, 0), (-2, 2, 0)], [], [(0, 1, 2, 3)])
    table = bpy.data.objects.new("Table", mesh)
    table.data.materials.append(material("Table", (0.01, 0.014, 0.035), 0.3))
    scene.collection.objects.link(table)

    def area(loc, power, size, col, aim=(0.01, 0, 0.09)):
        light = bpy.data.lights.new("Light", "AREA")
        light.energy, light.size, light.color = power, size, col
        lo = bpy.data.objects.new("Light", light)
        lo.location = loc
        lo.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    area((-0.3, 0.12, 0.2), 9, 0.25, (0.6, 0.75, 1), aim=(0, 0, 0.12))  # cool rim from behind left
    area((0.3, 0.14, 0.2), 8, 0.25, (1, 0.8, 0.6), aim=(0, 0, 0.12))  # warm rim from behind right
    area((0.0, 0.05, 0.5), 5, 0.3, (1, 1, 1))  # top light
    area((0.05, -0.3, 0.3), 1.5, 0.5, (1, 1, 1))  # soft fill
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 70
    cam.location = (-0.02, -0.66, 0.16)
    cam.rotation_euler = (Vector((-0.012, 0, 0.098)) - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 160
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 16
    scene.cycles.transmission_bounces = 14
    scene.cycles.glossy_bounces = 8
    scene.view_settings.view_transform = "Filmic" if "Filmic" in [i.identifier for i in type(scene.view_settings).bl_rna.properties["view_transform"].enum_items] else scene.view_settings.view_transform
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
    scene.render.filepath = png
    bpy.ops.render.render(write_still=True)
    print("preview written:", png)
