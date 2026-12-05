# December jobs, modelled from primitives: 14 small table objects (played like the dish
# slot's objects) and Santa's sleigh (plays in the car slot). Same washable pipeline as
# make_items.py: join, scale, then make_assets.finish_washable (part ids, hidden faces,
# dirt unwrap, export). "Paint" materials take the day's glaze/paint colour in game.
# Run: blender -b --python tools/make_xmas.py -- models_raw [names...]
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import make_assets as M
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index("--") + 1]
ONLY = sys.argv[sys.argv.index("--") + 2:]
SPAN = 0.28  # small items: longest side in metres, as make_items.py
SLEIGH_LEN = 4.0  # about a car


def lin(h):
    return tuple(((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92 for c in ((h >> 16) & 255, (h >> 8) & 255, h & 255))


def mt(name, h, rough=0.5, metal=0.0):
    return M.mat(name, lin(h), rough, metal)


def tag(o, material, part=0):
    o.data.materials.clear()
    o.data.materials.append(material)
    o["part"] = part
    return o


def active():
    return bpy.context.view_layer.objects.active


def sphere(r, loc, material, scale=(1, 1, 1), part=0, seg=24, rings=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc, rotation=rot)
    o = active()
    o.scale = scale
    return tag(o, material, part)


def torus(R, r, loc, material, rot=(0, 0, 0), part=0, maj=32, mn=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=maj, minor_segments=mn)
    return tag(active(), material, part)


def cone(r1, r2, depth, loc, material, part=0, verts=24, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    return tag(active(), material, part)


def cyl(r, z0, z1, material, x=0.0, y=0.0, part=0, verts=24, bevel=0.0):
    return M.cyl("c", r, z1 - z0, Vector((x, y, (z0 + z1) / 2)), "z", material, part, verts, bevel)


def bx(x0, x1, y0, y1, z0, z1, material, part=0, bevel=0.01):
    return M.box("b", x0, x1, y0, y1, z0, z1, material, part, bevel)


def tube(pts, r, material, part=0):
    o = M.tube("t", [Vector(p) for p in pts], r, material)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    o = active()
    o["part"] = part
    return o


def prism(x0, x1, tri, material, part=0):
    """Triangle tri = [(y, z)] * 3 extruded along x from x0 to x1 (a roof gable)."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for y, z in tri]
    b = [bm.verts.new((x1, y, z)) for y, z in tri]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return M.obj_from_bm("p", bm, material, part)


def star(R, r, thick, loc, material, part=0, axis="y"):
    """Five-point star, flat, facing -y (or up for axis z)."""
    bm = bmesh.new()
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        rr = R if i % 2 == 0 else r
        pts.append((math.cos(a) * rr, math.sin(a) * rr))
    if axis == "y":
        f = [bm.verts.new((x, -thick / 2, z)) for x, z in pts]
        g = [bm.verts.new((x, thick / 2, z)) for x, z in pts]
    else:
        f = [bm.verts.new((x, y, thick)) for x, y in pts]
        g = [bm.verts.new((x, y, 0)) for x, y in pts]
    bm.faces.new(f)
    bm.faces.new(g[::-1])
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((f[i], g[i], g[j], f[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return M.obj_from_bm("s", bm, material, part)


def bow(x, y, z, material, s=1.0, part=0):
    sphere(0.1 * s, (x - 0.09 * s, y, z), material, (1.0, 0.45, 0.6), part, rot=(0, 0.4, 0))
    sphere(0.1 * s, (x + 0.09 * s, y, z), material, (1.0, 0.45, 0.6), part, rot=(0, -0.4, 0))
    sphere(0.04 * s, (x, y, z), material, part=part)


def finish(name, parts, size=SPAN, smooth=40):
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    j = M.join(objs, name)
    bb = [j.matrix_world @ Vector(c) for c in j.bound_box]
    lo = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
    hi = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
    s = size / max(hi - lo)
    j.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
    j.scale = (s, s, s)
    bpy.ops.object.select_all(action="DESELECT")
    j.select_set(True)
    bpy.context.view_layer.objects.active = j
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode="OBJECT")
    M.finish_washable(j, parts, os.path.join(OUT, name + ".glb"), smooth_angle=smooth)


# Shared palette (sRGB hex).
GINGER, ICING, RED, GREEN, GOLD = 0x9C5A2C, 0xFBF6EE, 0xD42A2A, 0x2E9E4A, 0xE0B040
SNOW, COAL, ORANGE, PINE, WOOD, CHOC = 0xF4F8FB, 0x1C1C1F, 0xF08A24, 0x23663A, 0x7A4A26, 0x5A3420


def gingerbread_house():
    g, ic, red, grn, choc = mt("Ginger", GINGER, 0.75), mt("Icing", ICING, 0.6), mt("Candy", RED, 0.35), mt("Mint", GREEN, 0.35), mt("Choc", CHOC, 0.6)
    bx(-0.5, 0.5, -0.4, 0.4, 0, 0.6, g, bevel=0.02)
    prism(-0.5, 0.5, [(-0.4, 0.6), (0.4, 0.6), (0, 0.92)], g)
    th = math.atan2(0.35, 0.48)
    for sgn in (1, -1):
        o = bx(-0.6, 0.6, 0 if sgn > 0 else -0.6, 0.6 if sgn > 0 else 0, -0.035, 0.035, ic, bevel=0.015)
        o.rotation_euler = (-th * sgn, 0, 0)
        o.location = (0, 0, 0.95)
    bx(0.18, 0.32, -0.15, 0.05, 0.8, 1.12, red)  # chimney
    bx(-0.12, 0.12, -0.43, -0.39, 0, 0.32, choc)  # door
    for x in (-0.3, 0.3):
        bx(x - 0.09, x + 0.09, -0.43, -0.39, 0.32, 0.5, ic)  # windows
    for i in range(9):  # gumdrops along the eaves
        x = -0.48 + i * 0.12
        sphere(0.035, (x, -0.47, 0.6), red if i % 2 else grn, seg=12, rings=6)
    finish("obj_gingerbread_house", ["Gingerbread House"])


def candy_cane():
    w, r = mt("CaneWhite", 0xFBFBF8, 0.3), mt("Candy", RED, 0.3)
    o = tube([(-0.55, 0, 0.08), (0.25, 0, 0.08), (0.42, 0.06, 0.08), (0.5, 0.2, 0.08), (0.42, 0.33, 0.08), (0.3, 0.35, 0.08)], 0.08, w)
    M.recolor_faces(o, r, lambda c, n: int((c.x - c.y) * 7 + c.z * 10) % 2 == 0)
    finish("obj_candy_cane", ["Candy Cane"])


def snow_globe():
    wood, glass, gold, snow = mt("Wood", WOOD, 0.6), mt("GlobeGlass", 0xD6EEFA, 0.3), mt("Gold", GOLD, 0.3, 1.0), mt("Snow", SNOW, 0.8)
    M.lathe("base", [(0, 0), (0.42, 0), (0.45, 0.05), (0.4, 0.22), (0.33, 0.26), (0, 0.26)], wood, steps=48)
    sphere(0.36, (0, 0, 0.56), glass, seg=32, rings=16)
    bx(-0.12, 0.12, -0.44, -0.4, 0.07, 0.17, gold)  # plaque
    torus(0.33, 0.025, (0, 0, 0.26), snow)
    finish("obj_snow_globe", ["Snow Globe"])


def ornament():
    paint, gold = mt("Paint", 0xC0392B, 0.25), mt("Gold", GOLD, 0.3, 1.0)
    sphere(0.4, (0, 0, 0.4), paint, seg=32, rings=16)
    torus(0.4, 0.025, (0, 0, 0.4), gold, maj=48)
    torus(0.33, 0.02, (0, 0, 0.62), gold, maj=40)
    cyl(0.1, 0.76, 0.88, gold, verts=16)
    torus(0.06, 0.015, (0, 0, 0.93), gold, rot=(math.pi / 2, 0, 0), maj=16, mn=6)
    finish("obj_ornament", ["Ornament"])


def gift_box():
    paint, gold = mt("Paint", 0x2E9E4A, 0.45), mt("Ribbon", GOLD, 0.3, 0.6)
    bx(-0.4, 0.4, -0.4, 0.4, 0, 0.5, paint, bevel=0.01)
    bx(-0.43, 0.43, -0.43, 0.43, 0.48, 0.62, paint, bevel=0.012)  # lid
    bx(-0.07, 0.07, -0.44, 0.44, 0, 0.63, gold, bevel=0.005)
    bx(-0.44, 0.44, -0.07, 0.07, 0, 0.63, gold, bevel=0.005)
    bow(0, 0, 0.68, gold, 1.3)
    finish("obj_gift_box", ["Gift Box"])


def gingerbread_man():
    g, ic, red, grn, choc = mt("Ginger", GINGER, 0.75), mt("Icing", ICING, 0.6), mt("Candy", RED, 0.35), mt("Mint", GREEN, 0.35), mt("Choc", CHOC, 0.6)
    z, t = 0.07, 0.14
    M.cyl("head", 0.18, t, Vector((0, 0.42, z)), "z", g, 0, 28, 0.02)
    M.cyl("body", 0.22, t, Vector((0, 0.05, z)), "z", g, 0, 28, 0.02)
    tube([(-0.42, 0.2, z), (0, 0.2, z), (0.42, 0.2, z)], 0.07, g)
    for s in (-1, 1):
        tube([(0.08 * s, -0.08, z), (0.2 * s, -0.42, z)], 0.08, g)
        tube([(0.36 * s, 0.13, z + 0.06), (0.36 * s, 0.27, z + 0.06)], 0.015, ic)
        tube([(0.12 * s, -0.36, z + 0.07), (0.25 * s, -0.33, z + 0.07)], 0.015, ic)
        sphere(0.025, (0.06 * s, 0.46, z + 0.07), choc, seg=10, rings=5)
    for i, m in enumerate((red, grn, ic)):
        sphere(0.035, (0, 0.13 - i * 0.12, z + 0.07), m, seg=12, rings=6)
    finish("obj_gingerbread_man", ["Gingerbread Man"])


def stocking():
    red, wht, grn = mt("Felt", 0xC8262E, 0.85), mt("Fluff", 0xFBFBF8, 0.95), mt("FeltGreen", 0x2E8B47, 0.85)
    # Lying flat: a round tube squashed to felt thickness.
    o = tube([(0, 0.8, 0.13), (0, 0.12, 0.13), (0.07, -0.05, 0.13), (0.32, -0.07, 0.13)], 0.13, red)
    M.recolor_faces(o, grn, lambda c, n: c.x > 0.22)  # toe
    c = M.cyl("cuff", 0.16, 0.22, Vector((0, 0.84, 0.13)), "y", wht, 0, 24, 0.03)
    for x in (o, c):
        x.scale = (1, 1, 0.65)
    finish("obj_stocking", ["Stocking"])


def snowman():
    snow, coal, org, red, wood = mt("Snow", SNOW, 0.8), mt("Coal", COAL, 0.7), mt("Carrot", ORANGE, 0.5), mt("Scarf", RED, 0.85), mt("Twig", 0x5B3A22, 0.8)
    sphere(0.3, (0, 0, 0.28), snow, seg=28, rings=14)
    sphere(0.22, (0, 0, 0.7), snow, seg=28, rings=14)
    sphere(0.16, (0, 0, 1.0), snow, seg=24, rings=12)
    cyl(0.2, 1.12, 1.15, coal)
    cyl(0.12, 1.12, 1.36, coal)
    cyl(0.125, 1.15, 1.2, red)
    cone(0.035, 0, 0.16, (0, -0.22, 1.0), org, rot=(math.pi / 2, 0, 0), verts=12)
    for x in (-0.05, 0.05):
        sphere(0.022, (x, -0.14, 1.06), coal, seg=10, rings=5)
    for zz, yy in ((0.62, -0.212), (0.74, -0.215)):
        sphere(0.025, (0, yy, zz), coal, seg=10, rings=5)
    torus(0.15, 0.045, (0, 0, 0.87), red)
    for s in (-1, 1):
        tube([(0.18 * s, 0, 0.75), (0.32 * s, 0, 0.85), (0.45 * s, 0, 0.98)], 0.018, wood)
    finish("obj_snowman", ["Snowman"])


def bell():
    gold, grn, red = mt("Gold", GOLD, 0.3, 1.0), mt("Holly", 0x2A7A3B, 0.5), mt("Berry", RED, 0.35)
    M.lathe("bell", [(0, 0.86), (0.14, 0.84), (0.22, 0.76), (0.26, 0.6), (0.29, 0.4), (0.35, 0.2), (0.46, 0.07), (0.48, 0.02), (0.44, 0.0), (0.36, 0.05), (0, 0.12)], gold, steps=48)
    sphere(0.07, (0, 0, 0.07), gold, seg=14, rings=7)
    for s in (-1, 1):
        sphere(0.13, (0.11 * s, -0.05, 0.87), grn, (1.0, 0.45, 0.18), rot=(0, 0, 0.5 * s))
    for x, y in ((-0.03, -0.12), (0.04, -0.13), (0, -0.07)):
        sphere(0.04, (x, y, 0.92), red, seg=12, rings=6)
    finish("obj_bell", ["Bell"])


def cocoa_mug():
    red, wht, cocoa = mt("MugRed", 0xC8302B, 0.35), mt("Marsh", 0xFFFDF6, 0.9), mt("Cocoa", CHOC, 0.4)
    o = M.lathe("mug", [(0, 0), (0.3, 0), (0.33, 0.03), (0.33, 0.3), (0.33, 0.38), (0.33, 0.72), (0.3, 0.72), (0.3, 0.62), (0, 0.62)], red, steps=48)
    M.recolor_faces(o, cocoa, lambda c, n: n.z > 0.9 and c.z > 0.6)
    M.recolor_faces(o, wht, lambda c, n: 0.3 < c.z < 0.38 and c.xy.length > 0.31)
    torus(0.16, 0.045, (0.38, 0, 0.38), red, rot=(math.pi / 2, 0, 0))
    for i, (x, y) in enumerate(((-0.1, 0.05), (0.08, -0.08), (0.05, 0.12), (-0.05, -0.14))):
        o = bx(x - 0.05, x + 0.05, y - 0.05, y + 0.05, 0.6, 0.68, wht, bevel=0.015)
        o.rotation_euler = (0, 0, i * 0.7)
    finish("obj_cocoa_mug", ["Cocoa Mug"])


def xmas_tree():
    pine, wood, gold = mt("Pine", PINE, 0.7), mt("Wood", WOOD, 0.6), mt("Gold", GOLD, 0.3, 1.0)
    balls = [mt("Candy", RED, 0.3), mt("Gold", GOLD, 0.3, 1.0), mt("BallBlue", 0x2F6FD6, 0.3)]
    cyl(0.18, 0, 0.12, mt("Pot", RED, 0.5), verts=20)
    cyl(0.07, 0.12, 0.22, wood, verts=12)
    levels = [(0.2, 0.46, 0.45), (0.5, 0.37, 0.4), (0.76, 0.27, 0.36)]  # base z, radius, height
    for z0, r, h in levels:
        cone(r, 0, h, (0, 0, z0 + h / 2), pine, verts=20)
    k = 0
    for z0, r, h in levels:
        for i in range(6):
            a = i * math.tau / 6 + z0 * 3
            u = 0.12
            rr = r * (1 - u / h * 1.0) * 0.98 + 0.02
            sphere(0.035, (math.cos(a) * rr, math.sin(a) * rr, z0 + u), balls[k % 3], seg=12, rings=6)
            k += 1
    star(0.12, 0.05, 0.04, (0, 0, 1.17), gold)
    finish("obj_xmas_tree", ["Christmas Tree"])


def nutcracker():
    red, blk, wht, skin, gold, grn = mt("Coat", 0xC8262E, 0.5), mt("Black", COAL, 0.4), mt("Pants", 0xF4F2EC, 0.5), mt("Skin", 0xF0C8A0, 0.6), mt("Gold", GOLD, 0.3, 1.0), mt("Base", 0x2E8B47, 0.5)
    cyl(0.2, 0, 0.06, grn, bevel=0.01)
    for s in (-1, 1):
        cyl(0.07, 0.06, 0.2, blk, x=0.07 * s, verts=16)
        cyl(0.062, 0.2, 0.46, wht, x=0.07 * s, verts=16)
        cyl(0.045, 0.5, 0.73, red, x=0.19 * s, verts=12)
        sphere(0.06, (0.19 * s, 0, 0.74), gold, seg=12, rings=6)
        sphere(0.045, (0.19 * s, 0, 0.49), skin, seg=10, rings=5)
        sphere(0.018, (0.04 * s, -0.105, 0.9), blk, seg=8, rings=4)
    cyl(0.15, 0.44, 0.76, red, verts=24)
    cyl(0.155, 0.5, 0.54, blk, verts=24)
    bx(-0.03, 0.03, -0.165, -0.15, 0.5, 0.54, gold, bevel=0.003)
    cyl(0.11, 0.76, 0.96, skin, verts=20)
    sphere(0.09, (0, -0.06, 0.8), wht, (1, 0.6, 0.8))
    sphere(0.025, (0, -0.115, 0.87), skin, seg=10, rings=5)
    cyl(0.12, 0.96, 1.22, blk, verts=20)
    cyl(0.125, 0.96, 1.0, gold, verts=20)
    finish("obj_nutcracker", ["Nutcracker"])


def wreath():
    grn, red, brn = mt("Holly", 0x2A7A3B, 0.65), mt("Berry", RED, 0.35), mt("Cone", 0x6B4226, 0.8)
    o = torus(0.4, 0.13, (0, 0, 0.13), grn, maj=48, mn=12)
    for a in range(0, 360, 40):
        t = math.radians(a)
        for d in (-0.03, 0.03):
            sphere(0.035, (math.cos(t + d * 3) * (0.4 + d), math.sin(t + d * 3) * (0.4 + d), 0.25), red, seg=10, rings=5)
        sphere(0.05, (math.cos(t + 0.3) * 0.36, math.sin(t + 0.3) * 0.36, 0.22), brn, (1, 0.7, 0.7), seg=10, rings=6)
    bow(0, -0.47, 0.2, red, 1.3)
    finish("obj_wreath", ["Wreath"])


def lantern():
    blk, glass, gold = mt("Iron", 0x22262B, 0.45, 0.6), mt("Warm", 0xFFE3A0, 0.25), mt("Gold", GOLD, 0.3, 1.0)
    bx(-0.24, 0.24, -0.24, 0.24, 0, 0.07, blk)
    bx(-0.19, 0.19, -0.19, 0.19, 0.07, 0.57, glass, bevel=0.0)
    for x in (-0.2, 0.2):
        for y in (-0.2, 0.2):
            bx(x - 0.025, x + 0.025, y - 0.025, y + 0.025, 0.07, 0.57, blk, bevel=0.005)
    bx(-0.25, 0.25, -0.25, 0.25, 0.57, 0.63, blk)
    cone(0.34, 0.04, 0.2, (0, 0, 0.73), blk, verts=4, rot=(0, 0, math.pi / 4))
    torus(0.07, 0.015, (0, 0, 0.88), gold, rot=(math.pi / 2, 0, 0), maj=16, mn=6)
    finish("obj_lantern", ["Lantern"])


SLEIGH_PARTS = ["Body", "Seat", "Runners", "Trim", "Sack"]


def sleigh():
    B, S, R, T, K = range(5)
    red, grn, gold, brn = mt("SleighRed", 0xB81E25, 0.35), mt("Velvet", 0x1F6B3A, 0.8), mt("Gold", GOLD, 0.3, 1.0), mt("Sack", 0x8A5A32, 0.9)
    gifts = [mt("GiftA", 0x2F6FD6, 0.5), mt("GiftB", 0xF2B705, 0.5), mt("GiftC", 0xFBF6EE, 0.5)]
    bx(-1.5, 1.25, -0.72, 0.72, 0.45, 1.0, red, B, bevel=0.08)
    bx(1.15, 1.5, -0.72, 0.72, 0.45, 1.3, red, B, bevel=0.12)  # dash
    bx(-1.62, -1.28, -0.72, 0.72, 0.45, 1.6, red, B, bevel=0.12)  # back
    bx(-1.28, -0.3, -0.62, 0.62, 0.98, 1.12, grn, S, bevel=0.05)
    bx(-1.32, -1.18, -0.62, 0.62, 1.05, 1.5, grn, S, bevel=0.05)
    for s in (-1, 1):
        tube([(-1.8, 0.6 * s, 0.1), (1.4, 0.6 * s, 0.1), (1.85, 0.6 * s, 0.25), (1.92, 0.6 * s, 0.55), (1.76, 0.6 * s, 0.66)], 0.06, gold, R)
        for x in (-1.1, 0.0, 0.9):
            cyl(0.04, 0.1, 0.46, gold, x=x, y=0.6 * s, part=R, verts=10)
        tube([(-1.5, 0.73 * s, 1.0), (1.2, 0.73 * s, 1.0)], 0.035, gold, T)
        torus(0.2, 0.03, (0.0, 0.73 * s, 0.72), gold, rot=(math.pi / 2, 0, 0), part=T)
        torus(0.13, 0.025, (-0.75, 0.73 * s, 0.72), gold, rot=(math.pi / 2, 0, 0), part=T)
        torus(0.13, 0.025, (0.75, 0.73 * s, 0.72), gold, rot=(math.pi / 2, 0, 0), part=T)
    sphere(0.48, (0.55, 0, 1.3), brn, (1.0, 1.0, 0.9), K, seg=24, rings=12)
    torus(0.16, 0.04, (0.55, 0, 1.7), gold, part=K)
    for i, (x, y, z, s) in enumerate(((0.5, 0.12, 1.85, 0.16), (0.68, -0.12, 1.8, 0.13), (0.38, -0.08, 1.78, 0.12))):
        o = bx(x - s, x + s, y - s, y + s, z - s, z + s, gifts[i], K, bevel=0.015)
        o.rotation_euler = (0.2 * i, -0.25, 0.4 * i)
    finish("car_sleigh", SLEIGH_PARTS, size=SLEIGH_LEN, smooth=35)


BUILDS = [gingerbread_house, candy_cane, snow_globe, ornament, gift_box, gingerbread_man, stocking, snowman,
          bell, cocoa_mug, xmas_tree, nutcracker, wreath, lantern, sleigh]
os.makedirs(OUT, exist_ok=True)
for f in BUILDS:
    if ONLY and f.__name__ not in ONLY:
        continue
    M.reset()
    f()
