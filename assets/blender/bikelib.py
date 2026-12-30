"""Shared modelling and rendering helpers for the bikes. Axes: X forward, Y left, Z up, metres."""
import math
import bpy
from mathutils import Vector, Matrix

MATS = {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def mat(name, color, rough=0.4, metal=0.0, coat=0.0, emit=None, strength=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    lin = [((c / 255) ** 2.2) for c in color] + [1]
    b.inputs['Base Color'].default_value = lin
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = [((c / 255) ** 2.2) for c in emit] + [1]
        b.inputs['Emission Strength'].default_value = strength
    MATS[name] = m
    return m


def link(obj, material=None):
    bpy.context.scene.collection.objects.link(obj)
    if material:
        obj.data.materials.append(material)
    return obj


def mesh(name, verts, faces, material, smooth=True, bevel=0.0, subsurf=0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    ob = link(bpy.data.objects.new(name, me), material)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(40))
    if bevel:
        mod = ob.modifiers.new('bevel', 'BEVEL')
        mod.width, mod.segments, mod.limit_method = bevel, 3, 'ANGLE'
    if subsurf:
        mod = ob.modifiers.new('sub', 'SUBSURF')
        mod.levels = mod.render_levels = subsurf
    return ob


def plate(name, outline, y, thick, material, holes=(), bevel=0.004):
    """A side-view profile in (x, z), with optional holes, `thick` wide and centred on y."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions, cu.fill_mode = '2D', 'BOTH'
    bevel = min(bevel, thick * 0.45)
    cu.extrude = thick / 2 - bevel
    cu.bevel_depth, cu.bevel_resolution, cu.offset = bevel, 3, -bevel
    for pts in [outline, *holes]:
        sp = cu.splines.new('POLY')
        sp.points.add(len(pts) - 1)
        for p, (x, z) in zip(sp.points, pts):
            p.co = (x, z, 0, 1)
        sp.use_cyclic_u = True
    ob = link(bpy.data.objects.new(name, cu), material)
    ob.rotation_euler.x = math.pi / 2
    ob.location.y = y
    return ob


def tube(name, pts, radius, material, smooth=False, caps=True, res=8):
    """A round bar through 3D points."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = radius, res, caps
    sp = cu.splines.new('BEZIER' if smooth else 'POLY')
    coll = sp.bezier_points if smooth else sp.points
    coll.add(len(pts) - 1)
    for p, co in zip(coll, pts):
        if smooth:
            p.co = co
            p.handle_left_type = p.handle_right_type = 'AUTO'
        else:
            p.co = (*co, 1)
    return link(bpy.data.objects.new(name, cu), material)


def cyl(name, a, b, radius, material, r2=None, sides=40, bevel=0.002):
    a, b = Vector(a), Vector(b)
    d = b - a
    rot = d.to_track_quat('Z', 'Y').to_matrix()
    r2 = radius if r2 is None else r2
    verts = []
    for z, r in ((0, radius), (d.length, r2)):
        for i in range(sides):
            t = i / sides * math.tau
            verts.append(a + rot @ Vector((math.cos(t) * r, math.sin(t) * r, z)))
    faces = [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
    faces.append(tuple(range(sides - 1, -1, -1)))
    faces.append(tuple(range(sides, 2 * sides)))
    return mesh(name, verts, faces, material, bevel=bevel)


def box(name, center, size, material, rot_y=0.0, bevel=0.008):
    sx, sy, sz = (s / 2 for s in size)
    c = Vector(center)
    rot = Matrix.Rotation(rot_y, 3, 'Y')
    verts = [c + rot @ Vector((x, y, z)) for x in (-sx, sx) for y in (-sy, sy) for z in (-sz, sz)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return mesh(name, verts, faces, material, bevel=bevel)


def loft(name, sections, material, subsurf=2, caps=True):
    """Skins a list of equally sized 3D point rings."""
    n = len(sections[0])
    verts = [Vector(p) for ring in sections for p in ring]
    faces = []
    for s in range(len(sections) - 1):
        for i in range(n):
            a, b = s * n + i, s * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    if caps:
        faces.append(tuple(range(n - 1, -1, -1)))
        faces.append(tuple((len(sections) - 1) * n + i for i in range(n)))
    return mesh(name, verts, faces, material, subsurf=subsurf)


def shell(name, rows, material, thick=0.004, subsurf=2):
    """An open curved panel (fender, plate) from rows of points."""
    n = len(rows[0])
    verts = [Vector(p) for row in rows for p in row]
    faces = [(r * n + i, r * n + i + 1, (r + 1) * n + i + 1, (r + 1) * n + i)
             for r in range(len(rows) - 1) for i in range(n - 1)]
    ob = mesh(name, verts, faces, material, subsurf=subsurf)
    mod = ob.modifiers.new('solid', 'SOLIDIFY')
    mod.thickness, mod.offset = thick, 0
    return ob


def text(body, location, size, material, rot=(math.pi / 2, 0, math.pi), extrude=0.0008, italic=0.25):
    cu = bpy.data.curves.new(body, 'FONT')
    cu.body, cu.size, cu.extrude, cu.shear = body, size, extrude, italic
    cu.align_x = cu.align_y = 'CENTER'
    cu.offset = size * 0.022  # fake a heavier weight
    ob = link(bpy.data.objects.new(body, cu), material)
    ob.location, ob.rotation_euler = location, rot
    return ob


# ---------- wheels ----------
def wheel(x, z, *, radius, width, rim_radius, spokes=32, tyre_mat, rim_mat, spoke_mat, hub_mat, hub_width=0.11):
    prof_r = radius - 0.014  # carcass under the knobs
    half = width / 2
    # tyre carcass, revolved profile
    profile = [(half * 0.72, rim_radius), (half * 0.98, rim_radius + 0.018), (half * 1.02, prof_r - 0.035),
               (half * 0.86, prof_r - 0.008), (half * 0.45, prof_r), (0, prof_r + 0.002)]
    profile += [(-y, r) for y, r in profile[-2::-1]]
    seg = 96
    rings = [[(x + math.cos(a) * r, y, z + math.sin(a) * r) for y, r in profile]
             for a in (i / seg * math.tau for i in range(seg))]
    n = len(profile)
    verts = [Vector(p) for ring in rings for p in ring]
    faces = [(s * n + i, s * n + i + 1, ((s + 1) % seg) * n + i + 1, ((s + 1) % seg) * n + i)
             for s in range(seg) for i in range(n - 1)]
    mesh('tyre', verts, faces, tyre_mat)

    # knobs: staggered centre blocks and two rows of shoulder blocks
    kv, kf = [], []

    def knob(angle, y, r, tang, lat, high, tilt):
        base = len(kv)
        rad = Vector((math.cos(angle), 0, math.sin(angle)))
        tan = Vector((-math.sin(angle), 0, math.cos(angle)))
        axis = Vector((0, 1, 0))
        out = (rad * math.cos(tilt) + axis * math.sin(tilt)).normalized()
        side = out.cross(tan).normalized()
        c = Vector((x, y, z)) + rad * r
        for h, k in ((-0.004, 1.0), (high, 0.82)):
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                kv.append(c + out * h + tan * (u * tang / 2 * k) + side * (v * lat / 2 * k))
        for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
            kf.append(tuple(base + i for i in f))

    count = 36
    for i in range(count):
        a = i / count * math.tau
        knob(a, (0.009 if i % 2 else -0.009), prof_r, 0.022, width * 0.34, 0.014, 0)
        for s in (-1, 1):
            knob(a + math.tau / count * 0.5, s * half * 0.66, prof_r - 0.006, 0.026, width * 0.2, 0.013, s * 0.55)
            knob(a, s * half * 0.93, prof_r - 0.029, 0.024, width * 0.15, 0.009, s * 1.15)
    mesh('knobs', kv, kf, tyre_mat, smooth=False, bevel=0.0018)

    # rim: a hollow section revolved
    w = width * 0.36
    rim_prof = [(w, rim_radius + 0.012), (w * 0.92, rim_radius + 0.012), (w * 0.7, rim_radius - 0.006),
                (w * 0.35, rim_radius - 0.024), (-w * 0.35, rim_radius - 0.024), (-w * 0.7, rim_radius - 0.006),
                (-w * 0.92, rim_radius + 0.012), (-w, rim_radius + 0.012), (-w, rim_radius - 0.008),
                (-w * 0.5, rim_radius - 0.03), (w * 0.5, rim_radius - 0.03), (w, rim_radius - 0.008)]
    loft('rim', [[(x + math.cos(a) * r, y, z + math.sin(a) * r) for y, r in rim_prof]
                 for a in (i / seg * math.tau for i in range(seg + 1))], rim_mat, subsurf=0, caps=False)

    # hub and laced spokes
    hw = hub_width / 2
    cyl('hub', (x, -hw, z), (x, hw, z), 0.028, hub_mat)
    for s in (-1, 1):
        cyl('flange', (x, s * hw * 0.72, z), (x, s * hw, z), 0.047, hub_mat)
    cyl('axle', (x, -hw - 0.04, z), (x, hw + 0.04, z), 0.012, spoke_mat)
    for i in range(spokes):
        side = 1 if i % 2 else -1
        a = i / spokes * math.tau
        lace = 0.95 if (i // 2) % 2 else -0.95
        p0 = (x + math.cos(a + lace) * 0.041, side * hw * 0.88, z + math.sin(a + lace) * 0.041)
        p1 = (x + math.cos(a) * (rim_radius - 0.026), side * 0.006, z + math.sin(a) * (rim_radius - 0.026))
        tube('spoke', [p0, p1], 0.0019, spoke_mat, res=3)
        q = Vector(p1) - (Vector(p1) - Vector(p0)).normalized() * 0.022
        tube('nipple', [tuple(q), p1], 0.0033, rim_mat, res=3)


def disc(name, x, z, y, outer, inner, material, teeth=0, slots=10, thick=0.004):
    """Brake rotor (wavy edge) or sprocket (toothed) with cut-outs."""
    pts = []
    if teeth:
        for i in range(teeth * 4):
            a = i / (teeth * 4) * math.tau
            r = outer + (0.0035 if i % 4 in (1, 2) else -0.0045)
            pts.append((x + math.cos(a) * r, z + math.sin(a) * r))
    else:
        for i in range(160):
            a = i / 160 * math.tau
            r = outer + 0.0035 * math.cos(a * 16)
            pts.append((x + math.cos(a) * r, z + math.sin(a) * r))
    holes = []
    mid, depth = (outer + inner) / 2, (outer - inner) * 0.5
    for k in range(slots):
        a0 = k / slots * math.tau
        span = math.tau / slots * 0.62
        ring = [(a0 + span * j / 6, mid + depth * 0.45 - 0.004) for j in range(7)]
        ring += [(a0 + span * (6 - j) / 6 + 0.16, mid - depth * 0.55) for j in range(7)]
        holes.append([(x + math.cos(a) * r, z + math.sin(a) * r) for a, r in ring])
    holes.append([(x + math.cos(i / 24 * math.tau) * 0.028, z + math.sin(i / 24 * math.tau) * 0.028) for i in range(24)])
    plate(name, pts, y, thick, material, holes=holes, bevel=0.001)
    for k in range(6):
        a = k / 6 * math.tau
        cyl('bolt', (x + math.cos(a) * 0.04, y - thick, z + math.sin(a) * 0.04),
            (x + math.cos(a) * 0.04, y + thick + 0.003, z + math.sin(a) * 0.04), 0.0055, mat('bolt', (60, 60, 64), 0.3, 1))


def bolt(p, y, side, r=0.011):
    x, z = p
    m = mat('steel', (170, 172, 176), 0.25, 1)
    cyl('washer', (x, y, z), (x, y + side * 0.004, z), r * 1.35, mat('black_alu', (22, 22, 24), 0.35, 0.8))
    cyl('bolt', (x, y, z), (x, y + side * 0.009, z), r, m, sides=6, bevel=0.0012)


def coil(a, b, radius, wire, turns, material):
    a, b = Vector(a), Vector(b)
    rot = (b - a).to_track_quat('Z', 'Y').to_matrix()
    length = (b - a).length
    pts = []
    for i in range(int(turns * 16) + 1):
        t = i / 16
        pts.append(tuple(a + rot @ Vector((math.cos(t * math.tau) * radius, math.sin(t * math.tau) * radius, t / turns * length))))
    tube('spring', pts, wire, material, res=5)


# ---------- studio ----------
def studio(samples=72):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.55, 0.57, 0.6, 1)
    bg.inputs['Strength'].default_value = 0.8
    sc.world = world
    floor = mat('floor', (170, 171, 174), 0.55)
    # a shallow bowl, so there is no horizon line from any camera angle
    profile = [(0.01, 0), (5.0, 0)] + [(5 + 4 * math.sin(a), 4 * (1 - math.cos(a))) for a in (i / 12 * math.pi / 2 for i in range(1, 13))] + [(9, 14)]
    seg = 96
    verts = [(math.cos(t) * r, math.sin(t) * r, z) for t in (i / seg * math.tau for i in range(seg)) for r, z in profile]
    n = len(profile)
    faces = [(s * n + i, s * n + i + 1, ((s + 1) % seg) * n + i + 1, ((s + 1) % seg) * n + i) for s in range(seg) for i in range(n - 1)]
    mesh('floor', verts, faces, floor)
    mesh('centre', [(math.cos(i / seg * math.tau) * 0.011, math.sin(i / seg * math.tau) * 0.011, 0) for i in range(seg)], [tuple(range(seg))], floor, smooth=False)
    for loc, energy, size in (((1.8, 2.2, 2.6), 90, 1.6), ((-2.4, 1.2, 1.7), 45, 1.2), ((-0.6, -2.4, 2.2), 70, 1.0), ((0.4, 0.3, 3.0), 30, 2.5)):
        li = bpy.data.lights.new('area', 'AREA')
        li.energy, li.size = energy, size
        ob = bpy.data.objects.new('area', li)
        sc.collection.objects.link(ob)
        ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 0.5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def shoot(path, position, target=(0, 0, 0.56), lens=70, ortho=0.0, res=(1600, 1067)):
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    if ortho:
        cam.type, cam.ortho_scale = 'ORTHO', ortho
    ob = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(ob)
    ob.location = position
    ob.rotation_euler = (Vector(target) - Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = ob
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
