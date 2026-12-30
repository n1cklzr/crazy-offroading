"""Turns a bike script into a light, game-ready model split into its moving parts.

Usage: python export_game.py <light_bee_x|hyper_bee|ultra_bee> <out.bin> [--low]
The studio script runs unchanged; the toolkit underneath it is swapped for a cheaper one, and every object is
filed under a moving part using the section of the script that made it.
File (gzip): uint32 header length, JSON header, then per part: int16 xyz, int8 normal xyz, uint8 material, indices.
Game axes: X left, Y up, Z forward, origin between the wheels at axle height.
"""
import gzip
import json
import math
import os
import re
import runpy
import struct
import sys
from collections import Counter

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bikelib as k  # noqa: E402  (loads bpy)
import bpy  # noqa: E402
import tracing  # noqa: E402
from mathutils import Vector  # noqa: E402

SCRIPT, OUT, LOW = f'{HERE}/{sys.argv[1]}.py', sys.argv[2], '--low' in sys.argv
SECTIONS = [(i + 1, m[1]) for i, line in enumerate(open(SCRIPT)) if (m := re.match(r'# -{5,} ([^-:]+?)(?::.*)? -{5,}', line))]
tags, meta = {}, {'levers': {}, 'wheels': []}


def section():
    """The heading above the module-level line that is running now."""
    f = sys._getframe()
    while f:
        if f.f_code.co_filename == SCRIPT and f.f_code.co_name == '<module>':
            return [n for line, n in SECTIONS if line <= f.f_lineno][-1]
        f = f.f_back
    return ''


# ---------- a cheaper toolkit ----------
SKIP = {'waffle', 'slot', 'pin', 'roller', 'grip_logo', 'lid_screw', 'socket', 'key_slot', 'stitch', 'nipple'}
if LOW:
    SKIP |= {'washer', 'head', 'weld', 'bore_rim', 'swage', 'tie', 'perch_bolt', 'clamp_bolt', 'peg_tooth', 'nipple', 'banjo', 'reach', 'horn', 'button', 'valve'}
real = {n: getattr(k, n) for n in ('link', 'mesh', 'plate', 'tube', 'cyl', 'lathe', 'obox', 'bolt', 'weld', 'wheel', 'disc', 'loft', 'shell')}


def link(obj, material=None):
    real['link'](obj, material)
    tags[obj.name] = section()
    return obj


def mesh(name, verts, faces, material, smooth=True, bevel=0.0, subsurf=0):
    verts = [Vector(v) for v in verts]
    size = max((max(v[i] for v in verts) - min(v[i] for v in verts) for i in range(3)), default=0)
    ob = real['mesh'](name, verts, faces, material, smooth, 0 if LOW or size < 0.03 else bevel, min(subsurf, 0 if LOW else 1))
    for m in ob.modifiers:
        if m.type == 'BEVEL':
            m.segments, m.harden_normals = 1, True
    return ob


def plate(name, outline, y, thick, material, holes=(), bevel=0.004):
    ob = real['plate'](name, outline, y, thick, material, holes, 0 if LOW or thick < 0.004 else bevel)
    ob.data.bevel_resolution = 0
    return ob


def tube(name, pts, radius, material, smooth=False, caps=True, res=8):
    if name == 'spring':
        pts = pts[::2]
    ob = real['tube'](name, pts, radius, material, smooth, caps and radius > 0.004, (0 if radius < 0.003 or LOW else 1 if radius < 0.009 else 3))
    ob.data.resolution_u = 3 if LOW else 6
    return ob


def sides_for(r, sides):
    if sides <= 8:
        return sides
    n = 8 if r < 0.008 else 12 if r < 0.016 else 20 if r < 0.04 else 32
    return max(6, n // 2) if LOW else n


def cyl(name, a, b, radius, material, r2=None, sides=40, bevel=0.002):
    return real['cyl'](name, a, b, radius, material, r2, sides_for(radius, sides), 0)


def lathe(name, a, direction, profile, material, sides=40, bevel=0.0, caps=True):
    if name == 'pivot' and section() == 'cockpit':
        meta['levers']['left' if a[1] > 0 else 'right'] = (Vector(a), Vector(direction).normalized())
    return real['lathe'](name, a, direction, profile, material, sides_for(max(p[1] for p in profile), sides), 0, caps)


def weld(pts, width, material, pitch=0.004):
    return None if LOW else tube('weld', pts, width, material)


def wheel(x, z, **kw):
    meta['wheels'].append(dict(x=x, z=z, radius=kw['radius']))
    return real['wheel'](x, z, **kw)


for fn in (link, mesh, plate, tube, cyl, lathe, weld, wheel):
    setattr(k, fn.__name__, fn)
    if hasattr(tracing, fn.__name__):
        setattr(tracing, fn.__name__, fn)
k.studio = lambda *a, **kw: None
k.shoot = lambda *a, **kw: None

real_disc = k.disc


def disc(name, x, z, y, outer, inner, material, **kw):
    if name == 'sprocket':
        meta['sprocket'] = dict(y=y, r=outer)
    return real_disc(name, x, z, y, outer, inner, material, **kw)


k.disc = disc
sys.argv = [SCRIPT, '/tmp']
space = runpy.run_path(SCRIPT, run_name='bike')

# ---------- measuring ----------
front, rear = sorted(meta['wheels'], key=lambda w: -w['x'])
MID, WHEEL_R = (front['x'] + rear['x']) / 2, (front['radius'] + rear['radius']) / 2
PIVOT = {'light_bee_x': lambda: Vector(space['Q'](1604, 1320)), 'hyper_bee': lambda: Vector((space['c0_'].x, 0, space['c0_'].y)),
         'ultra_bee': lambda: Vector(space['Q']((2560, 2300)))}[sys.argv[0].split('/')[-1][:-3]]()
dg = bpy.context.evaluated_depsgraph_get()
WHEEL = {'tyre', 'knobs', 'rim', 'hub', 'flange', 'axle', 'spoke', 'nipple', 'valve', 'rotor_f', 'rotor_r', 'tone_ring', 'slot', 'sprocket'}
LEVER = {'lever', 'lever_ball', 'knuckle', 'reach'}
CHAIN = {'link', 'pin', 'roller'}
SHOCK = {'shock_body', 'preload', 'shock_shaft', 'shock_foot', 'spring', 'bump_stop'}


def bake(ob):
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    me.transform(ob.matrix_world)
    if ob.type == 'CURVE' or ob.name.endswith('.flat'):
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
    tri = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('vertices', tri)
    loops = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('loops', loops)
    nor = np.empty(len(me.loops) * 3); me.corner_normals.foreach_get('vector', nor)
    out = co.reshape(-1, 3)[tri], nor.reshape(-1, 3)[loops]
    ev.to_mesh_clear()
    return out


baked = {}
for ob in list(bpy.data.objects):
    base = ob.name.split('.')[0]
    if ob.type not in ('MESH', 'CURVE') or base in SKIP or (tags.get(ob.name) == 'drive' and base in CHAIN):
        continue
    # heavy shapes are thinned out
    budget = (170 if LOW else 1500) * (5 if base == 'knobs' else 1.6 if base in ('tyre', 'rim', 'rotor_f', 'rotor_r', 'frame', 'spar', 'rail', 'swingarm') else 1)
    pos, nor = bake(ob)
    if not len(pos) or LOW and (pos.max(0) - pos.min(0)).max() < 0.018:
        continue
    if len(pos) // 3 > budget:
        if ob.type == 'CURVE':
            flat = bpy.data.objects.new(ob.name + '.flat', bpy.data.meshes.new_from_object(ob.evaluated_get(dg)))
            bpy.context.scene.collection.objects.link(flat)
            flat.matrix_world = ob.matrix_world
            solid = flat
        else:
            solid = ob
        m = solid.modifiers.new('thin', 'DECIMATE')
        m.ratio = budget / (len(pos) / 3)
        dg = bpy.context.evaluated_depsgraph_get()
        dg.update()
        pos, nor = bake(solid)
    if len(pos):
        baked[ob.name] = (base, pos, nor, (ob.data.materials[0].name if ob.data.materials else 'dark'))

ups = [p for b, p, *_ in baked.values() if b in ('upper', 'fork_upper')]
AXIS = Vector(space['AXIS']).normalized()
A = np.array(AXIS)
FOOT = np.array([front['x'], 0, front['z']])
upper_from = min(((p - FOOT) @ A).min() for p in ups)
upper_end = max(((p - FOOT) @ A).max() for p in ups)


def part(name, base, pos):
    sec, c = tags.get(name, ''), (pos.min(0) + pos.max(0)) / 2
    if sec == 'drive' and base == 'front_sprocket':
        return 'cog'
    if base in WHEEL or (base in ('tyre_mark', 'decal', 'decals', 'sidewall') and sec.startswith('wheels')) or (base == 'bolt' and sec in ('wheels and brakes', 'drive')):
        near = min((front, rear), key=lambda w: abs(w['x'] - c[0]))
        return 'wheel_front' if near is front else 'wheel_rear'
    if base in LEVER and sec == 'cockpit':
        return 'lever_left' if c[1] > 0 else 'lever_right'
    if sec.startswith('wheels') or sec == 'fork':
        if c[0] < MID:
            return 'arm'
        return 'low' if ((c - FOOT) @ A < upper_from and base != 'wiper') or sec.startswith('wheels') else 'steer'
    if base == 'front_hose' or (base == 'hose' and c[1] > 0):
        return 'steer'
    if base in ('hose', 'loom', 'cable', 'rear_hose') and c[0] > MID and (pos.max(0) - pos.min(0)).max() > 0.12:
        return 'flex' if sec == 'cockpit' or c[2] > 0.6 else 'body'
    if sec in ('cockpit', 'headlight mask', 'front fender', 'number plate') or (sec == 'fenders' and c[0] > 0.25):
        return 'steer'
    if base in SHOCK and sec.startswith('shock'):
        return 'shock'
    if sec == 'swingarm' or base in ('hugger', 'chain_guard', 'guard_top', 'guard_lip', 'lower_guard', 'link', 'link_arm', 'rocker') or (sec == 'drive' and base != 'pulley' and c[0] < PIVOT.x - 0.05):
        return 'arm'
    return 'body'


def axle(w):
    return Vector((w['x'], 0, w['z']))


head = Vector(FOOT) + AXIS * upper_from
top_, bot = space['top_'], space['bot']
pivots = {'body': Vector((MID, 0, WHEEL_R)), 'wheel_front': axle(front), 'wheel_rear': axle(rear), 'steer': head, 'low': head, 'flex': head, 'arm': PIVOT,
          'shock': Vector(top_), 'cog': None, 'lever_left': meta['levers']['left'][0], 'lever_right': meta['levers']['right'][0]}
cog = [p for b, p, *_ in baked.values() if b == 'front_sprocket'][0]
pivots['cog'] = Vector(((cog.min(0) + cog.max(0)) / 2).tolist())
game = lambda v: [round(v[1], 5), round(v[2] - WHEEL_R, 5), round(v[0] - MID, 5)]
turn = lambda v: [round(v[1], 5), round(v[2], 5), round(v[0], 5)]

# ---------- packing ----------
groups, listing = {}, {}
materials = sorted({m for *_, m in baked.values()})
for name, (base, pos, nor, mat) in baked.items():
    g = part(name, base, pos)
    groups.setdefault(g, []).append((pos, nor, materials.index(mat)))
    listing.setdefault(g, Counter())[base] += len(pos) // 3
SCALE = 1.4 / 32767
blob, parts = b'', {}
for g, items in groups.items():
    o = np.array(pivots[g])
    p = np.round((np.concatenate([i[0] for i in items]) - o)[:, [1, 2, 0]] / SCALE).astype(np.int16)
    n = np.round(np.concatenate([i[1] for i in items])[:, [1, 2, 0]] * 127).clip(-127, 127).astype(np.int8)
    m = np.concatenate([np.full(len(i[0]), i[2], np.int16) for i in items])
    rows, index = np.unique(np.hstack([p, n.astype(np.int16), m[:, None]]), axis=0, return_inverse=True)
    index = index.reshape(-1, 3)
    index = index[(index[:, 0] != index[:, 1]) & (index[:, 1] != index[:, 2]) & (index[:, 0] != index[:, 2])]
    wide = len(rows) > 65535
    chunk = rows[:, :3].astype('<i2').tobytes() + rows[:, 3:6].astype(np.int8).tobytes() + rows[:, 6].astype(np.uint8).tobytes()
    chunk += b'\0' * (-len(chunk) % 4)
    chunk += index.astype('<u4' if wide else '<u2').tobytes()
    chunk += b'\0' * (-len(chunk) % 4)
    parts[g] = dict(at=len(blob), verts=len(rows), tris=len(index), wide=wide, pivot=game(pivots[g]))
    blob += chunk


def surface(name):
    """The studio material as linear colour, roughness, metalness and glow."""
    b = bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs
    c = k.MATS[name] if name in k.MATS else None
    col = b['Base Color'].default_value if not b['Base Color'].is_linked else None
    if col is None:  # grainy materials mix two shades of the same colour
        col = bpy.data.materials[name].diffuse_color
    return [round(float(v), 4) for v in (*col[:3], b['Roughness'].default_value, b['Metallic'].default_value, b['Emission Strength'].default_value)]


legs = [p for b, p, *_ in baked.values() if b in ('lower', 'stanchion')]
leg = min(legs, key=lambda p: np.ptp(p[:, 1]))
levers = {}
for s, (p, u) in meta['levers'].items():
    tip = Vector((([q for b, q, *_ in baked.values() if b == 'lever' and (q[0][1] > 0) == (s == 'left')][0]).mean(0) - np.array(p)).tolist())
    levers[s] = turn(u if u.cross(tip).x < 0 else -u)  # positive turns pull the lever to the grip
grips = [p for b, p, *_ in baked.values() if b == 'grip']
seat = np.concatenate([p for b, p, *_ in baked.values() if b == 'seat'])
pegs = [p for b, p, *_ in baked.values() if b in ('peg', 'peg_core')]
header = dict(
    name=sys.argv[0].split('/')[-1][:-3], scale=SCALE, wheelR=round(WHEEL_R, 4), base=round(front['x'] - rear['x'], 4),
    radii=[front['radius'], rear['radius']], axis=turn(AXIS), upper=round(float(upper_end - upper_from), 4),
    fork=[round(abs(float(leg[:, 1].min() + leg[:, 1].max())) / 2, 4), round(float(np.ptp(leg[:, 1])) / 2, 4), game(leg[np.argmax(leg @ A)])],
    shock=game(bot), levers=levers, materials=[[m, *surface(m)] for m in materials],
    chain=dict(y=round(meta['sprocket']['y'], 4), front=round(float((cog.max(0) - cog.min(0))[0] / 2 + 0.003), 4), rear=meta['sprocket']['r'], look=['chain', *surface('chain')]),
    grip=game(max(((p.min(0) + p.max(0)) / 2 for p in grips), key=lambda c: c[1])),
    peg=game(max(((p.min(0) + p.max(0)) / 2 for p in pegs), key=lambda c: c[1])),
    seat=[game((x, 0, seat[abs(seat[:, 0] - x) < 0.12][:, 2].max())) for x in np.linspace(seat[:, 0].min() + 0.06, seat[:, 0].max() - 0.06, 5)],
    parts=parts)
text = json.dumps(header, separators=(',', ':')).encode()
text += b' ' * (-(len(text)) % 4)
open(OUT, 'wb').write(gzip.compress(struct.pack('<I', len(text)) + text + blob, 9, mtime=0))
print(f"{OUT}: {os.path.getsize(OUT) // 1024} KB, {sum(p['tris'] for p in parts.values())} triangles")
if '-v' in os.environ.get('SHOW', ''):
    for g, c in sorted(listing.items()):
        print(f'{g:12}', sum(c.values()), dict(c.most_common(60)))
    print({k_: v for k_, v in header.items() if k_ not in ('parts', 'materials')})
