"""Shared modelling and rendering helpers for the bikes. Axes: X forward, Y left, Z up, metres."""
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

MATS = {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def mat(name, color, rough=0.4, metal=0.0, coat=0.0, emit=None, strength=0.0, grain=0.0, grain_size=900):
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
    if grain:  # fine moulded or cast surface texture
        nt = m.node_tree
        noise, bump, co = (nt.nodes.new('ShaderNode' + t) for t in ('TexNoise', 'Bump', 'TexCoord'))
        noise.inputs['Scale'].default_value = grain_size
        bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = grain, 0.0006
        nt.links.new(co.outputs['Object'], noise.inputs['Vector'])
        nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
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


def decals(polys, y, material, thick=0.0008):
    """Flat artwork: (outline, holes) polygons in (x, z), lying on the plane at y."""
    for outline, holes in polys:
        plate('decal', outline, y, thick, material, holes=holes, bevel=0)


def to_mesh(ob):
    """Replaces a curve object with an editable mesh in world space."""
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.transform(ob.matrix_world)
    new = link(bpy.data.objects.new(ob.name, me))
    bpy.data.objects.remove(ob)
    return new


def warp(ob, fn, cuts=()):
    """Moves every vertex through fn, after slicing at the given x positions so faces can bend."""
    ob = to_mesh(ob)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for x in cuts:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    for v in bm.verts:
        v.co = fn(v.co)
    bm.to_mesh(ob.data)
    bm.free()
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.set_sharp_from_angle(angle=math.radians(35))
    return ob


def lathe(name, a, direction, profile, material, sides=40, bevel=0.0, caps=True):
    """Revolves (distance, radius) pairs about the line from a."""
    a, d = Vector(a), Vector(direction).normalized()
    rot = d.to_track_quat('Z', 'Y').to_matrix()
    verts = [a + rot @ Vector((math.cos(i / sides * math.tau) * r, math.sin(i / sides * math.tau) * r, t))
             for t, r in profile for i in range(sides)]
    faces = [(s * sides + i, s * sides + (i + 1) % sides, (s + 1) * sides + (i + 1) % sides, (s + 1) * sides + i)
             for s in range(len(profile) - 1) for i in range(sides)]
    if caps:
        faces += [tuple(range(sides - 1, -1, -1)), tuple((len(profile) - 1) * sides + i for i in range(sides))]
    return mesh(name, verts, faces, material, bevel=bevel)


def obox(name, center, axes, size, material, bevel=0.004):
    """A box on arbitrary axes (three unit vectors)."""
    c = Vector(center)
    ax = [Vector(a).normalized() * s / 2 for a, s in zip(axes, size)]
    verts = [c + ax[0] * x + ax[1] * y + ax[2] * z for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    if ax[0].cross(ax[1]).dot(ax[2]) < 0:
        faces = [f[::-1] for f in faces]
    return mesh(name, verts, faces, material, bevel=bevel)


def sweep(name, stations, material, up=(0, 0, 1), n=12):
    """An oval bar through (point, width, height) stations."""
    pts = [Vector(s[0]) for s in stations]
    rings = []
    for i, (_, w, h) in enumerate(stations):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = t.cross(Vector(up)).normalized()
        top = side.cross(t)
        rings.append([pts[i] + side * math.cos(j / n * math.tau) * w / 2 + top * math.sin(j / n * math.tau) * h / 2 for j in range(n)])
    return loft(name, rings, material, subsurf=1)


def rounded(pts, r=0.03, n=6):
    """Rounds the corners of a polyline, as a tube bender would."""
    v = [Vector(p) for p in pts]
    out = [v[0]]
    for a, b, c in zip(v, v[1:], v[2:]):
        p, q = b + (a - b).normalized() * min(r, (a - b).length * 0.45), b + (c - b).normalized() * min(r, (c - b).length * 0.45)
        out += [p.lerp(b, t).lerp(b.lerp(q, t), t) for t in (i / n for i in range(n + 1))]
    return [tuple(p) for p in out + [v[-1]]]


def weld(pts, width, material, pitch=0.004):
    """A stacked-dimes weld bead along a polyline."""
    v = [Vector(p) for p in pts]
    path = []
    for a, b in zip(v, v[1:]):
        steps = max(2, int((b - a).length / (pitch / 4)))
        path += [a.lerp(b, i / steps) for i in range(steps)]
    ob = tube('weld', path, width, material, res=4)
    for i, p in enumerate(ob.data.splines[0].points):
        p.radius = 0.72 + 0.28 * abs(math.sin(i / 4 * math.pi))
    return ob


def stamp(polys, origin, u, v, scale, material, thick=0.0008):
    """Flat artwork on any plane: u is the reading direction, v is up the letters."""
    u, v, o = Vector(u).normalized(), Vector(v).normalized(), Vector(origin)
    n = u.cross(v)
    m = Matrix((u, v, n)).transposed().to_4x4()
    m.translation = o
    for outline, holes in polys:
        ob = plate('stamp', [(a * scale, b * scale) for a, b in outline], 0, thick, material, holes=[[(a * scale, b * scale) for a, b in h] for h in holes], bevel=0)
        ob.matrix_world = m


def sidewall(polys, cx, cz, angle, s, material, *, radius, width, rim_radius, height=0.0085):
    """Lettering bent around a tyre between the rim and the shoulder knobs; angle is clockwise from the top seen from the left."""
    tall = radius - 0.014 - rim_radius
    half = width / 2
    prof = [(rim_radius, half * 0.72), (rim_radius + tall * 0.3, half * 0.98), (radius - 0.014 - min(0.035, tall * 0.62), half * 1.02), (radius - 0.022, half * 0.86)]
    k_ = height / 5
    r0 = rim_radius + tall * 0.27

    def face(r):
        for (ra, ya), (rb, yb) in zip(prof, prof[1:]):
            if r <= rb and rb > ra:
                return ya + (yb - ya) * max(0, r - ra) / (rb - ra)
        return prof[-1][1]

    for o, hs in polys:
        f = lambda pts: [(-s * a * k_, b * k_) for a, b in pts]
        ob = plate('tyre_mark', f(o), 0, 0.0008, material, holes=[f(h) for h in hs], bevel=0)

        def bend(c):
            r, a = r0 + c.z, math.radians(90 + angle) - c.x / r0
            return Vector((cx + math.cos(a) * r, s * (face(r) + 0.0012) + c.y, cz + math.sin(a) * r))
        warp(ob, bend)


# ---------- wheels ----------
def wheel(x, z, *, radius, width, rim_radius, spokes=32, tyre_mat, rim_mat, spoke_mat, hub_mat, hub_width=0.11, knobs=36, flange=0.047):
    prof_r = radius - 0.014  # carcass under the knobs
    half = width / 2
    tall = prof_r - rim_radius
    # tyre carcass, revolved profile
    profile = [(half * 0.72, rim_radius), (half * 0.98, rim_radius + tall * 0.3), (half * 1.02, prof_r - min(0.035, tall * 0.62)),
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

    count = knobs
    for i in range(count):
        a = i / count * math.tau
        knob(a, (0.009 if i % 2 else -0.009), prof_r, 0.022, width * 0.34, 0.014, 0)
        for s in (-1, 1):
            knob(a + math.tau / count * 0.5, s * half * 0.66, prof_r - 0.006, 0.026, width * 0.2, 0.013, s * 0.55)
            knob(a, s * half * 0.93, prof_r - min(0.029, tall * 0.55), 0.024, width * 0.15, 0.009, s * 1.15)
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
        cyl('flange', (x, s * hw * 0.72, z), (x, s * hw, z), flange, hub_mat)
    cyl('axle', (x, -hw - 0.04, z), (x, hw + 0.04, z), 0.012, spoke_mat)
    for i in range(spokes):
        side = 1 if i % 2 else -1
        a = i / spokes * math.tau
        lace = 0.95 if (i // 2) % 2 else -0.95
        p0 = (x + math.cos(a + lace) * (flange - 0.006), side * hw * 0.88, z + math.sin(a + lace) * (flange - 0.006))
        p1 = (x + math.cos(a) * (rim_radius - 0.026), side * 0.006, z + math.sin(a) * (rim_radius - 0.026))
        tube('spoke', [p0, p1], 0.0019, spoke_mat, res=3)
        q = Vector(p1) - (Vector(p1) - Vector(p0)).normalized() * 0.022
        tube('nipple', [tuple(q), p1], 0.0033, rim_mat, res=3)


def disc(name, x, z, y, outer, inner, material, teeth=0, arms=8, thick=0.004, sweep_angle=0.5):
    """Brake rotor (wavy slotted ring on swept arms) or sprocket (toothed)."""
    at = lambda a, r: (x + math.cos(a) * r, z + math.sin(a) * r)
    pts, holes = [], []
    if teeth:
        for i in range(teeth * 4):
            pts.append(at(i / (teeth * 4) * math.tau, outer + (0.0035 if i % 4 in (1, 2) else -0.0045)))
    else:
        for i in range(192):
            a = i / 192 * math.tau
            pts.append(at(a, outer + 0.0022 * math.cos(a * 16)))
        for k in range(48):
            a, r, w = k / 48 * math.tau, outer - 0.011 + (0.0025 if k % 2 else -0.0025), 0.0016
            holes.append([at(a + 0.05 * t + n / r, r + 0.0045 * t) for t, n in ((-1, -w), (-0.6, -w * 1.3), (1, -w), (1, w), (0.6, w * 1.3), (-1, w))])
    ring = outer - (0.012 if teeth else 0.021)
    for k in range(arms):
        a0, gap = k / arms * math.tau, math.tau / arms
        edge = lambda r: sweep_angle * ((r - inner) / (ring - inner)) ** 1.3
        rs = [inner + (ring - inner) * t / 6 for t in range(7)]
        lead = [at(a0 + 0.004 / r + edge(r), r) for r in rs]
        trail = [at(a0 + gap - 0.005 / r + edge(r), r) for r in reversed(rs)]
        top = [at(a0 + 0.004 / ring + edge(ring) + (gap - 0.009 / ring) * t / 6, ring) for t in range(1, 6)]
        holes.append(lead + top + trail)
    holes.append([at(i / 24 * math.tau, 0.028) for i in range(24)])
    plate(name, pts, y, thick, material, holes=holes, bevel=0.0006)
    for k in range(6):
        px, pz = at(k / 6 * math.tau, 0.038)
        cyl('bolt', (px, y - thick, pz), (px, y + thick, pz), 0.0045, mat('bolt', (60, 60, 64), 0.3, 1))


def bolt(p, y, side, r=0.009, material=None):
    """A socket-head bolt on a washer, facing out from the plane at y."""
    x, z = p
    m = material or mat('steel', (170, 172, 176), 0.25, 1)
    lathe('washer', (x, y - side * 0.002, z), (0, side, 0), [(0, r * 1.4), (0.0035, r * 1.4), (0.0042, r * 1.3)], m, sides=28)
    lathe('head', (x, y + side * 0.002, z), (0, side, 0), [(0, r), (0.005, r), (0.0068, r * 0.8), (0.007, r * 0.55), (0.0035, r * 0.5)], m, sides=28)
    cyl('socket', (x, y + side * 0.005, z), (x, y + side * 0.0057, z), r * 0.48, mat('dark', (12, 12, 13), 0.6), sides=6, bevel=0)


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
    sc.view_settings.view_transform = 'Khronos PBR Neutral'
    sc.view_settings.look = 'None'
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.6, 0.61, 0.63, 1)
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
    # long softboxes: one overhead, one low down each side, and a kicker from behind
    for loc, energy, size, long in (((0.2, 0.0, 2.7), 75, 0.9, 2.6), ((0.5, 2.6, 1.5), 85, 0.7, 2.8), ((0.3, -2.6, 1.6), 80, 0.7, 2.8),
                                    ((2.9, 0.9, 1.5), 40, 0.9, 1.4), ((-2.7, 0.6, 1.7), 60, 0.8, 1.6)):
        li = bpy.data.lights.new('area', 'AREA')
        li.shape = 'RECTANGLE'
        li.energy, li.size, li.size_y = energy, long, size
        ob = bpy.data.objects.new('area', li)
        sc.collection.objects.link(ob)
        ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 0.5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def shoot(path, position, target=(0, 0, 0.56), lens=70, ortho=0.0, res=(1600, 1067), scale=100, shift=(0, 0)):
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.lens = lens
    cam.shift_x, cam.shift_y = shift
    if ortho:
        cam.type, cam.ortho_scale = 'ORTHO', ortho
    ob = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(ob)
    ob.location = position
    ob.rotation_euler = (Vector(target) - Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = ob
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = scale
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
