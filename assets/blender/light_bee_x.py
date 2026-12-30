"""Sur-Ron Light Bee X, traced from a studio photo of its left side.

Usage: python light_bee_x.py <out dir> [views...]   (COLOR=green for Sage Green, SAMPLES=n)
Points are pixels of that 2760 px photo, front wheel to the left; Q(px, py, y) converts to metres.
"""
import math
import os
import sys
import bikelib as k  # loads bpy, which provides mathutils
import lettering as L
from mathutils import Vector
from shapely.geometry import LineString, Point, Polygon

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
VIEWS = sys.argv[2:] or ['hero']
GREEN = os.environ.get('COLOR') == 'green'

k.reset()
rubber = k.mat('rubber', (24, 23, 23), 0.8, grain=0.25, grain_size=600)
grip_mat = k.mat('grip', (20, 20, 21), 0.7, grain=0.3)
black = k.mat('black_alu', (18, 18, 20), 0.34, 0.7, grain=0.12, grain_size=1400)
paint = k.mat('frame', (128, 142, 52) if GREEN else (30, 31, 34), 0.4, 0.45, coat=0.35)
gloss = k.mat('gloss', (9, 9, 10), 0.2, coat=0.6)
plastic = k.mat('plastic', (17, 17, 18), 0.42, grain=0.2)
matte = k.mat('matte', (28, 28, 30), 0.58, grain=0.3)
dark = k.mat('dark', (12, 12, 13), 0.6)
gold = k.mat('gold', (178, 128, 72), 0.24, 1.0)
bronze = k.mat('bronze', (122, 104, 84), 0.3, 1.0)
steel = k.mat('steel', (170, 172, 176), 0.25, 1.0)
silver = k.mat('silver', (196, 198, 202), 0.3, 1.0)
cast = k.mat('cast', (92, 97, 100), 0.38, 0.9, grain=0.15)
chrome = k.mat('chrome', (225, 228, 232), 0.08, 1.0)
chain_gold = k.mat('chain', (176, 134, 66), 0.32, 1.0)
yellow = k.mat('yellow', (250, 238, 6), 0.35, coat=0.4)
white = k.mat('white', (236, 238, 240), 0.35, coat=0.4)
grey = k.mat('grey', (176, 178, 184), 0.35, coat=0.4)
ink = k.mat('ink', (6, 7, 8), 0.3, coat=0.4)
badge = k.mat('badge', (96, 98, 100), 0.3, 0.8)
etch = k.mat('etch', (84, 82, 70) if GREEN else (150, 152, 156), 0.4, 0.4)
red = k.mat('red', (200, 24, 14), 0.4)
lamp_red = k.mat('lamp_red', (180, 16, 12), 0.2, coat=0.6, emit=(255, 30, 10), strength=0.5)
seat_mat = k.mat('seat', (30, 31, 34), 0.72, grain=0.6, grain_size=700)
spring_mat = k.mat('spring', (208, 209, 205), 0.35, 0.3, coat=0.3)
led = k.mat('led', (255, 255, 255), 0.2, emit=(235, 242, 255), strength=5)
screen = k.mat('screen', (10, 14, 18), 0.08, coat=1.0)

# ---------- photo space ----------
S = 1.26 / 1826  # hub to hub is 1826 px and 1260 mm
R = AZ = 0.311


def XZ(px, py):
    return ((1364 - px) * S, AZ + (1515 - py) * S)


def Q(px, py, y=0.0):
    x, z = XZ(px, py)
    return (x, y, z)


def R8(px, py):
    """A point on the smaller photo of the right side."""
    return ((px - 584) * 1.26 / 782, AZ + (658 - py) * 1.26 / 782)


def side(name, pts, y, thick, material, holes=(), bevel=0.005):
    return k.plate(name, [XZ(*p) for p in pts], y, thick, material, holes=[[XZ(*p) for p in h] for h in holes], bevel=bevel)


def pair(name, pts, y, thick, material, **kw):
    return [side(name, pts, s * y, thick, material, **kw) for s in (-1, 1)]


def bolts(points, y, r=0.008, sides=(-1, 1)):
    for p in points:
        for s in sides:
            k.bolt(XZ(*p), s * y, s, r)


def art(shape, material, y, sides=(-1, 1), clip=None):
    """Artwork in photo pixels, optionally trimmed to the part it is stuck on."""
    if not hasattr(shape, 'geom_type'):
        shape = Polygon(shape).buffer(0)
    if clip is not None:
        shape = shape.intersection(clip)
    for g in getattr(shape, 'geoms', [shape]):
        if g.geom_type == 'Polygon' and g.area > 4:
            rings = [list(r.coords)[:-1] for r in (g.exterior, *g.interiors)]
            rings = [[XZ(*p) for p in r] for r in rings]
            for s in sides:
                k.decals([(rings[0], rings[1:])], s * y, material)


def mark(polys, at, scale, angle, s, y, material, metres=False):
    """Lettering centred on a photo point, readable from side s. The angle is in degrees, up is positive."""
    cx, cz = at if metres else XZ(*at)
    a, scale = math.radians(angle), scale * (1 if metres else S)
    f = lambda pts: [(cx + scale * (-s * math.cos(a) * u + s * math.sin(a) * v), cz + scale * (math.sin(a) * u + math.cos(a) * v)) for u, v in pts]
    k.decals([(f(o), [f(h) for h in hs]) for o, hs in polys], s * y, material)


FX, RX = XZ(451, 1515)[0], XZ(2277, 1515)[0]
LEFT, RIGHT = 1, -1

# ---------- wheels and brakes ----------
for x in (FX, RX):
    k.wheel(x, AZ, radius=R, width=0.078, rim_radius=0.245, tyre_mat=rubber, rim_mat=black, spoke_mat=silver, hub_mat=black, hub_width=0.12)


def tyre_mark(polys, cx, angle, s, scale, material, r0=0.2755):
    """Lettering bent around the sidewall."""
    for o, hs in polys:
        ob = k.plate('tyre_mark', [(-s * u * scale, v * scale) for u, v in o], 0, 0.0006, material,
                     holes=[[(-s * u * scale, v * scale) for u, v in h] for h in hs], bevel=0)

        def bend(c):
            r, a = r0 + c.z, math.radians(90 + angle) + -c.x / r0 * 1.0
            return Vector((cx + math.cos(a) * r, s * (0.0398 - max(0, r - 0.262) * 0.231 + 0.0016) + c.y, AZ + math.sin(a) * r))
        k.warp(ob, bend)


cst = L.block('CST', 1.0, 0.45, 0.9)
for s in (LEFT, RIGHT):
    tyre_mark(cst, FX, 44, s, 0.0026, red)
    tyre_mark(cst, RX, 178, s, 0.0026, red)
    tyre_mark(cst, RX, -42, s, 0.0026, matte)

k.disc('rotor_f', FX, AZ, 0.07, 0.104, 0.046, steel, thick=0.0028)
k.disc('rotor_r', RX, AZ, 0.072, 0.1, 0.046, steel, thick=0.0028)


def caliper(px, py, y, ang, material):
    """Four-piston caliper; ang tilts the line through its two bores."""
    c, a = Vector(Q(px, py, y)), math.radians(ang)
    along, out = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
    ax = (along, (0, 1, 0), out)
    k.obox('caliper', c, ax, (0.056, 0.036, 0.036), material, bevel=0.012)
    k.obox('bridge', c - out * 0.016, ax, (0.034, 0.03, 0.02), material, bevel=0.006)
    for d in (-0.015, 0.015):
        p = c + along * d + Vector((0, 0.016, 0))
        k.lathe('bore', p, (0, 1, 0), [(0, 0.0145), (0.005, 0.0145), (0.007, 0.0125), (0.0065, 0.0105), (0.004, 0.0095)], dark)
        k.lathe('bore_rim', p, (0, 1, 0), [(0, 0.0165), (0.0045, 0.0165), (0.005, 0.0155)], material)
    for d in (-0.033, 0.033):
        q = c + along * d - out * 0.008
        k.obox('ear', q, ax, (0.014, 0.014, 0.016), material, bevel=0.004)
        k.bolt((q.x, q.z), y + 0.008, 1, 0.0045)


caliper(590, 1537, 0.075, 100, bronze)
caliper(2242, 1375, 0.077, 18, bronze)
side('rear_bracket', [(2165, 1375), (2185, 1368), (2215, 1405), (2262, 1405), (2290, 1382), (2298, 1390), (2284, 1430), (2292, 1500), (2250, 1505), (2246, 1465), (2212, 1440), (2205, 1480), (2196, 1478), (2196, 1425)], 0.082, 0.012, black,
     holes=[[(2214, 1422), (2262, 1418), (2256, 1436), (2224, 1438)]], bevel=0.003)

# ---------- fork ----------
low, high = Vector(Q(492, 1518)), Vector(Q(950, 548))
AXIS = (high - low).normalized()
AHEAD = Vector((AXIS.z, 0, -AXIS.x))
FORK = (high - low).length
RAKE = math.atan2(-AXIS.x, AXIS.z)
FY = 0.094


def fork(t, y=0.0, ahead=0.0):
    p = low + AXIS * t + AHEAD * ahead
    return (p.x, y, p.z)


def fork_t(py):
    return (1518 - py) * S / AXIS.z


F = lambda u, v: (180 + u / 1.5, 960 + v / 1.5)  # a zoomed crop of the front wheel
side('dropout_l', [F(*p) for p in ((376, 818), (398, 797), (455, 796), (474, 766), (546, 797), (640, 756), (672, 778), (664, 797), (604, 792), (560, 832), (554, 862), (596, 922), (566, 932), (520, 882), (446, 874), (410, 880), (380, 866))], 0.1, 0.03, cast, bevel=0.007)
side('dropout_r', [F(*p) for p in ((376, 818), (398, 797), (455, 796), (474, 762), (548, 800), (520, 880), (446, 874), (410, 880), (380, 866))], -0.1, 0.03, cast, bevel=0.007)
for s in (LEFT, RIGHT):
    y = s * FY
    k.lathe('axle_cap', (FX, s * 0.112, AZ), (0, s, 0), [(0, 0.021), (0.006, 0.021), (0.009, 0.018), (0.0085, 0.013), (0.004, 0.012)], dark)
    k.lathe('axle_hex', (FX, s * 0.115, AZ), (0, s, 0), [(0, 0.008), (0.005, 0.008)], black, sides=6)
    k.bolt(XZ(513, 1493), s * 0.115, s, 0.006)
    k.cyl('lower', fork(0.02, y), fork(fork_t(1130), y), 0.0185, black)
    # gold uppers with the machined steps near the bottom
    t0 = fork_t(1172)
    k.lathe('upper', fork(t0, y), AXIS, [(0, 0.0275), (0.018, 0.0275), (0.02, 0.0262), (0.045, 0.0262), (0.047, 0.0272), (0.052, 0.0272), (0.058, 0.0248),
                                         (fork_t(745) - t0, 0.0248), (fork_t(738) - t0, 0.0262), (fork_t(560) - t0, 0.0262)], gold, sides=56)
    k.lathe('wiper', fork(t0 - 0.012, y), AXIS, [(0, 0.024), (0.002, 0.0285), (0.011, 0.0285), (0.013, 0.026)], dark)
    # stamped lower guard: flat outside face, rolled edges, a stiffening wing behind
    rings = []
    for t, front, back in ((0.014, 0.017, 0.02), (0.03, 0.022, 0.024), (0.15, 0.0235, 0.0245), (0.2, 0.0235, 0.026), (fork_t(1150), 0.026, 0.033), (fork_t(1132), 0.026, 0.033), (fork_t(1122), 0.02, 0.028)):
        ring = [(front, 0.1), (front, 0.118), (front * 0.86, 0.126), (front * 0.5, 0.1272), (-back * 0.5, 0.1272), (-back * 0.86, 0.126), (-back, 0.118), (-back, 0.1)]
        rings.append([fork(t, s * yy, a) for a, yy in ring])
    guard = k.loft('guard', rings, gloss, subsurf=0)
    m = guard.modifiers.new('b', 'BEVEL')
    m.width, m.segments, m.limit_method, m.angle_limit = 0.0025, 3, 'ANGLE', math.radians(25)
    # clamps
    for t, h, r in ((fork_t(804), 0.05, 0.034), (fork_t(548), 0.028, 0.0325)):
        k.lathe('clamp_ring', fork(t - h / 2, y), AXIS, [(0, r - 0.002), (0.002, r), (h - 0.002, r), (h, r - 0.002)], cast, bevel=0.001)
    c = Vector(fork(fork_t(804), y))
    k.obox('pinch', c - AHEAD * 0.034, (AHEAD, (0, 1, 0), AXIS), (0.022, 0.026, 0.046), cast, bevel=0.004)
    for d in (-0.013, 0.013):
        p = c - AHEAD * 0.036 + AXIS * d
        k.bolt((p.x, p.z), y + s * 0.013, s, 0.0042)
    k.lathe('boss', c + Vector((0, s * 0.03, 0)), (0, s, 0), [(0, 0.016), (0.006, 0.012), (0.0075, 0.01)], cast)
    k.bolt((c.x, c.z), s * (FY + 0.036), s, 0.006)
    k.lathe('strap', fork(fork_t(668), y), AXIS, [(0, 0.0275), (0.001, 0.0295), (0.011, 0.0295), (0.012, 0.0285), (0.019, 0.0285), (0.02, 0.0295), (0.031, 0.0295), (0.032, 0.0275)], plastic)
    k.lathe('fork_cap', fork(FORK + 0.012, y), AXIS, [(0, 0.029), (0.004, 0.027), (0.006, 0.02), (0.007, 0.0135), (0.014, 0.0135), (0.015, 0.012)], black)
    k.lathe('adjuster', fork(FORK + 0.026, y), AXIS, [(0, 0.0095), (0.008, 0.0095), (0.009, 0.008)], gold, sides=12)
    for t in (fork_t(804), fork_t(548)):
        k.obox('clamp_arm', fork(t, s * 0.04, -0.012), (AHEAD, (0, 1, 0), AXIS), (0.05, 0.075, 0.03 if t > 0.5 else 0.034), cast, bevel=0.007)
k.lathe('steerer', fork(fork_t(840), 0, -0.02), AXIS, [(0, 0.024), (0.02, 0.026), (0.035, 0.026)], cast)
k.lathe('steerer_nut', fork(FORK + 0.013, 0, -0.012), AXIS, [(0, 0.018), (0.006, 0.018), (0.008, 0.013)], cast, sides=6)

GUARD = 0.1276
# right leg: big blackletter over a yellow corner and piping
mark(L.BLACKLETTER, fork(0.157, 0, -0.0005)[::2], 0.000178, -math.degrees(math.pi / 2 - RAKE), RIGHT, GUARD + 0.0004, white, metres=True)
ahead_mark = lambda t, a: fork(t, 0, a)[::2]
k.decals([([ahead_mark(t, a) for t, a in ((0.283, -0.012), (0.283, 0.021), (0.17, 0.0215), (0.17, 0.0195), (0.235, 0.019), (0.258, 0.013), (0.265, -0.004))], [])], -GUARD, yellow)
k.decals([([ahead_mark(t, a) for t, a in ((0.034, -0.011), (0.034, 0.009), (0.05, 0.009), (0.05, -0.011))], [])], -GUARD, yellow)
k.decals([([ahead_mark(t, a) for t, a in ((0.036, -0.009), (0.036, 0.007), (0.048, 0.007), (0.048, -0.009))], [])], -GUARD - 0.0003, ink)
# left leg: the S emblem, two pinstripes and a yellow foot
crop = lambda pts: [F(*p) for p in pts]
art(crop(((660, 312), (690, 301), (702, 311), (694, 327), (687, 317), (676, 321), (677, 330), (697, 339), (693, 353), (680, 364), (658, 351), (663, 339), (672, 348), (680, 345), (679, 339), (661, 329))), yellow, GUARD, [LEFT])
art(LineString(crop(((604, 404), (622, 392), (650, 383), (698, 368)))).buffer(1.3), yellow, GUARD, [LEFT])
art(LineString(crop(((496, 690), (530, 675), (553, 645), (583, 562), (603, 506), (616, 489), (630, 485)))).buffer(1.2), yellow, GUARD, [LEFT])
art(crop(((484, 742), (486, 724), (530, 697), (564, 662), (565, 684), (532, 760))), yellow, GUARD, [LEFT])

# ---------- cockpit ----------
BAR = [Q(985, 470, 0), Q(985, 470, 0.052), Q(974, 428, 0.165), Q(988, 407, 0.245), Q(1024, 386, 0.395)]


def on_bar(y):
    """The bar's centre and its outward direction at a distance from the middle of the bike."""
    s = 1 if y >= 0 else -1
    for a, b in zip(BAR, BAR[1:]):
        if abs(y) <= b[1] or b is BAR[-1]:
            a, b = Vector(a), Vector(b)
            p, d = a.lerp(b, (abs(y) - a.y) / (b.y - a.y)), (b - a).normalized()
            return Vector((p.x, p.y * s, p.z)), Vector((d.x, d.y * s, d.z))


k.tube('bar', k.rounded([(x, -y, z) for x, y, z in BAR[:0:-1]] + BAR[1:], 0.035), 0.0111, black, res=10)
# riser: two posts, a one-piece upper clamp, four bolts
up = Vector((-0.22, 0, 1)).normalized()
fwd = Vector((up.z, 0, -up.x))
AX = (fwd, (0, 1, 0), up)
mid = Vector(BAR[0])
for s in (LEFT, RIGHT):
    c = mid + Vector((0, s * 0.034, 0))
    k.obox('riser', c - up * 0.03 - fwd * 0.004, AX, (0.034, 0.026, 0.05), black, bevel=0.005)
    k.obox('riser_foot', c - up * 0.052 - fwd * 0.006, AX, (0.05, 0.034, 0.014), black, bevel=0.004)
    k.obox('clamp_lower', c - up * 0.007, AX, (0.05, 0.028, 0.013), black, bevel=0.004)
    k.obox('clamp_upper', c + up * 0.0085, AX, (0.05, 0.028, 0.014), black, bevel=0.005)
    for d in (-0.018, 0.018):
        k.lathe('clamp_bolt', c + up * 0.0145 + fwd * d, up, [(0, 0.0055), (0.004, 0.0055), (0.005, 0.0042), (0.0025, 0.003)], steel, sides=24)
k.obox('clamp_bridge', mid + up * 0.0105, AX, (0.026, 0.05, 0.009), black, bevel=0.003)

for s in (LEFT, RIGHT):
    # grip: inner flange, waffle blocks, end cap
    g0, d = on_bar(s * 0.272)
    length = 0.122
    prof = [(0, 0.017), (0.0005, 0.028), (0.004, 0.0295), (0.007, 0.028), (0.009, 0.0175), (0.013, 0.0158)]
    for i in range(14):
        t = 0.016 + i * 0.0068
        prof += [(t, 0.0156), (t + 0.0008, 0.0168), (t + 0.0044, 0.0168), (t + 0.0052, 0.0156)]
    prof += [(length - 0.008, 0.0162), (length - 0.006, 0.0182), (length - 0.001, 0.0182), (length, 0.0168), (length + 0.0002, 0.0135), (length - 0.0008, 0.013)]
    k.lathe('grip', g0, d, prof, grip_mat, sides=48)
    q = d.to_track_quat('Z', 'Y').to_matrix()
    for i in range(13):
        for j in range(18):
            a = (j + (i % 2) / 2) / 18 * math.tau
            n = q @ Vector((math.cos(a), math.sin(a), 0))
            k.obox('waffle', g0 + d * (0.0186 + i * 0.0068) + n * 0.0168, (d, n.cross(d), n), (0.0036, 0.0034, 0.0022), grip_mat, bevel=0)
    k.obox('grip_logo', g0 + d * (length - 0.0004), (d, up, d.cross(up)), (0.0012, 0.003, 0.018), matte, bevel=0.0003)

    # controls sit square to this part of the bar
    c0, d1 = on_bar(s * 0.222)
    f1 = (Vector((1, 0, 0)) - d1 * d1.x).normalized()
    f1 = (f1 - Vector((0, 0, 0.35))).normalized()
    u1 = d1.cross(f1) * s
    u1 = u1 if u1.z > 0 else -u1
    ax1 = (d1, f1, u1)
    # throttle or switch housing against the grip flange
    h, _ = on_bar(s * 0.257)
    k.lathe('housing', h - d1 * 0.012, d1, [(0, 0.017), (0.001, 0.0195), (0.019, 0.0215), (0.022, 0.0215), (0.023, 0.018)], plastic)
    k.obox('housing_block', h - u1 * 0.016 - d1 * 0.002, ax1, (0.024, 0.03, 0.026), plastic, bevel=0.006)
    if s == LEFT:
        k.lathe('button', h - u1 * 0.02 - f1 * 0.012, -f1, [(0, 0.006), (0.008, 0.006), (0.0095, 0.005)], yellow)
        k.lathe('horn', h - u1 * 0.012 - f1 * 0.016 + d1 * 0.004, -f1, [(0, 0.004), (0.005, 0.004)], dark)
    else:
        k.obox('kill', h + u1 * 0.021 - f1 * 0.004, ax1, (0.012, 0.014, 0.008), red, bevel=0.002)
    # brake master cylinder: bar clamp, body, reservoir and lid
    k.lathe('perch', c0 - d1 * 0.009, d1, [(0, 0.0165), (0.001, 0.0175), (0.017, 0.0175), (0.018, 0.0165)], bronze)
    k.obox('perch_arm', c0 + f1 * 0.022, ax1, (0.018, 0.026, 0.016), bronze, bevel=0.004)
    for dz in (-0.006, 0.006):
        k.lathe('perch_bolt', c0 - f1 * 0.0165 + u1 * dz * 1.4, -f1, [(0, 0.0032), (0.004, 0.0032)], steel, sides=16)
    body = c0 + f1 * 0.036
    k.lathe('cylinder', body - d1 * 0.046, d1, [(0, 0.006), (0.002, 0.0085), (0.056, 0.0095), (0.062, 0.0105), (0.07, 0.0105), (0.072, 0.007)], bronze)
    k.obox('reservoir', body + u1 * 0.013 - d1 * 0.012, ax1, (0.046, 0.023, 0.017), bronze, bevel=0.004)
    k.obox('lid', body + u1 * 0.023 - d1 * 0.012, ax1, (0.049, 0.025, 0.0045), black, bevel=0.0015)
    for e in (-0.018, 0.018):
        k.lathe('lid_screw', body + u1 * 0.0248 + d1 * (e - 0.012), u1, [(0, 0.0028), (0.0015, 0.0026), (0.0016, 0.0013), (0.0006, 0.0012)], steel, sides=16)
    # lever: knuckle, pivot, adjuster, two-finger blade with a ball end
    piv = body + d1 * 0.026 + f1 * 0.006
    k.obox('knuckle', piv, ax1, (0.024, 0.02, 0.011), black, bevel=0.0035)
    k.lathe('pivot', piv - u1 * 0.0085, u1, [(0, 0.005), (0.017, 0.005), (0.018, 0.004)], steel)
    k.lathe('reach', piv + f1 * 0.008 - d1 * 0.004, f1, [(0, 0.0045), (0.007, 0.0045), (0.008, 0.0035)], bronze, sides=12)
    st = [(0.004, 0.004, 0.012, 0.010), (0.022, 0.012, 0.0125, 0.009), (0.045, 0.014, 0.0115, 0.0085), (0.075, 0.008, 0.011, 0.0085), (0.1, 0.004, 0.010, 0.0085), (0.118, 0.007, 0.009, 0.0085), (0.127, 0.0115, 0.0085, 0.0085)]
    k.sweep('lever', [(piv + d1 * a + f1 * b, w, hh) for a, b, w, hh in st], black, up=u1)
    k.lathe('lever_ball', piv + d1 * 0.122 + f1 * 0.0115, d1, [(0, 0.003), (0.002, 0.006), (0.0055, 0.0075), (0.009, 0.006), (0.011, 0.003)], black, sides=24)
    # hose fitting and hose
    b0 = body - d1 * 0.046
    k.lathe('banjo', b0, -d1, [(0, 0.0062), (0.008, 0.0062), (0.009, 0.0042), (0.02, 0.0042)], steel, sides=20)
    e0 = b0 - d1 * 0.018
    if s == LEFT:  # front brake: loops ahead of the bar, then down the back of the left leg to the caliper
        hose = [e0, e0 - d1 * 0.03 + f1 * 0.02, Q(860, 480, 0.085), Q(868, 560, 0.1), Q(800, 690, 0.128), Q(712, 880, 0.128), Q(622, 1090, 0.122), Q(596, 1140, 0.112),
                Q(560, 1200, 0.1), Q(556, 1280, 0.092), Q(600, 1355, 0.09), Q(640, 1400, 0.095), Q(646, 1450, 0.09), Q(618, 1500, 0.085)]
    else:  # rear brake: dives along the frame
        hose = [e0, e0 - d1 * 0.03 + f1 * 0.022, Q(866, 470, -0.07), Q(884, 560, -0.05), Q(905, 690, -0.045), Q(960, 790, -0.052), Q(1040, 890, -0.06), Q(1075, 960, -0.06)]
    k.tube('hose', [tuple(p) for p in hose], 0.0031, dark, smooth=True)
    # wiring loom clipped to the bar
    w0, w1 = h - u1 * 0.024, on_bar(s * 0.12)[0]
    k.tube('loom', [tuple(w0), tuple(w0 - d1 * 0.03 - u1 * 0.004), tuple(w1 - Vector((-0.012, 0, 0.008))), Q(955, 470, s * 0.05), Q(930, 530, s * 0.03), Q(925, 600, s * 0.03)], 0.0028, dark, smooth=True)
    for y in (0.12, 0.17):
        p, dd = on_bar(s * y)
        k.lathe('tie', p - dd * 0.0015, dd, [(0, 0.0135), (0.003, 0.0135)], dark, sides=24)

# display ahead of the clamp
dc = Vector(Q(938, 452, -0.075))
da = (Vector((0.5, 0, 0.87)), Vector((0, 1, 0)), Vector((-0.87, 0, 0.5)))
k.obox('display', dc, da, (0.036, 0.062, 0.018), plastic, bevel=0.006)
k.obox('display_glass', dc + da[2] * 0.0085, da, (0.027, 0.05, 0.002), screen, bevel=0.0006)

# headlamp: ribbed cone, bezel, reflector and LED
lamp, back = Vector(Q(772, 488)), Vector(Q(872, 508))
ld = (back - lamp).normalized()
k.lathe('lamp', lamp, ld, [(0.027, 0.004), (0.0225, 0.0135), (0.0125, 0.0235), (0.002, 0.0298), (0, 0.0315), (0.0, 0.0335), (0.001, 0.035), (0.014, 0.035), (0.0155, 0.0338), (0.03, 0.0325), (0.05, 0.026), (0.066, 0.0185), (0.07, 0.014)], gloss, sides=56)
k.lathe('bowl', lamp, ld, [(0.0255, 0.005), (0.0215, 0.0133), (0.0115, 0.0233), (0.003, 0.029)], chrome, sides=56, caps=False)
k.lathe('led', lamp + ld * 0.0262, -ld, [(0, 0.0085), (0.006, 0.0075), (0.009, 0.004)], led, sides=24)
k.obox('lamp_vane', lamp + ld * 0.006, (ld, (0, 1, 0), ld.cross(Vector((0, 1, 0)))), (0.004, 0.054, 0.0022), black, bevel=0.0005)
k.lathe('lamp_centre', lamp + ld * 0.004, ld, [(0, 0.005), (0.001, 0.0065), (0.006, 0.0065)], black, sides=24)
lq = ld.to_track_quat('Z', 'Y').to_matrix()
for i in range(10):
    n = lq @ Vector((math.cos(i / 10 * math.tau), math.sin(i / 10 * math.tau), 0))
    a, b = lamp + ld * 0.02 + n * 0.033, lamp + ld * 0.064 + n * 0.0195
    k.sweep('lamp_rib', [(a, 0.0035, 0.004), (a.lerp(b, 0.5) + n * 0.0045, 0.0035, 0.008), (b, 0.0035, 0.004)], gloss, up=n)
for s in (LEFT, RIGHT):
    k.bolt(XZ(853, 518), s * 0.024, s, 0.005)
    k.obox('lamp_bracket', Q(866, 512, s * 0.021), ((1, 0, -0.2), (0, 1, 0), (0.2, 0, 1)), (0.03, 0.005, 0.018), black, bevel=0.002)

# number plate: a convex shield with swept-back sides
rows = []
for px, py, half, back_ in ((880, 540, 0.040, 6), (862, 566, 0.062, 20), (838, 612, 0.076, 34), (812, 668, 0.074, 40), (791, 716, 0.062, 38), (777, 752, 0.048, 32), (775, 772, 0.040, 26)):
    x, z = XZ(px, py)
    rows.append([(x - back_ * S * 1.25 * abs(u) ** 1.7, u * half, z - 0.012 * abs(u) ** 2) for u in (-1, -0.93, -0.72, -0.4, 0, 0.4, 0.72, 0.93, 1)])
k.shell('number_plate', rows, gloss, thick=0.0035)
off = lambda p, d: (p[0] + d * 0.85, p[1], p[2] + d * 0.45)
for a, b in ((1, 2), (7, 6)):  # angular yellow flash down each edge
    edge = [[Vector(off(rows[r][c], 0.0024)) for c in (a, b)] for r in range(1, 6)]
    cuts = [(0.0, 0.25), (0.05, 0.95), (0.05, 0.75), (0.0, 0.6), (0.0, 0.1)]
    k.shell('plate_flash', [[e[0].lerp(e[1], t) for t in c] for e, c in zip(edge, cuts)], yellow, thick=0.0008, subsurf=0)
for s in (LEFT, RIGHT):
    p = Vector(rows[5][4 + s])
    k.obox('plate_slot', p + Vector((0.0035, 0, 0.004)), ((0.45, 0, -0.89), (0, 1, 0), (0.89, 0, 0.45)), (0.026, 0.008, 0.003), dark, bevel=0.001)
for s in (LEFT, RIGHT):
    k.obox('plate_arm', fork(fork_t(660), s * 0.066, 0.016), (AHEAD, (0, 1, 0), AXIS), (0.03, 0.03, 0.02), plastic, bevel=0.004)


# ---------- fenders ----------
SECTION = [(-1, 1), (-1, 0.62), (-0.97, 0.34), (-0.86, 0.19), (-0.62, 0.11), (-0.3, 0.04), (-0.12, -0.04), (0.12, -0.04), (0.3, 0.04), (0.62, 0.11), (0.86, 0.19), (0.97, 0.34), (1, 0.62), (1, 1)]


def fender(name, stations, material, section=SECTION, thick=0.0032):
    """A moulded fender: a raised spine, rolled shoulders, and side skirts from the top to the bottom point."""
    rows = []
    for xt, yt, xb, yb, half in stations:
        a, b = Vector(Q(xt, yt)), Vector(Q(xb, yb))
        rows.append([(a + (b - a) * d) + Vector((0, u * half, 0)) for u, d in section])
    return k.shell(name, rows, material, thick=thick), rows


_, top = fender('front_fender', (
    (334, 789, 337, 791, 0.010), (342, 787, 345, 794, 0.026), (364, 782, 366, 797, 0.043), (412, 771, 413, 797, 0.062), (455, 761, 456, 796, 0.073), (478, 757, 479, 795, 0.078), (487, 756, 488, 793, 0.079),
    (492, 755, 492, 795, 0.074), (500, 754, 500, 797, 0.0735), (582, 751, 580, 804, 0.077), (665, 755, 661, 816, 0.0765), (735, 763, 729, 829, 0.071), (775, 769, 768, 839, 0.062), (792, 772, 784, 844, 0.056)), gloss)
# raised centre rib and the two flutes beside it
lift = lambda p, d: p + Vector((0, 0, d))
k.shell('fender_rib', [[lift(p, 0.0028) for p in r[5:9]] for r in top[8:13]], gloss, thick=0.002)
for lo in (3, 9):
    k.shell('fender_flute', [[lift(p, 0.001) for p in r[lo:lo + 2]] for r in top[9:13]], gloss, thick=0.003)
fender('fender_rear', ((838, 806, 818, 842, 0.052), (868, 828, 842, 868, 0.056), (905, 868, 874, 900, 0.055), (950, 919, 918, 943, 0.052), (985, 958, 955, 975, 0.047), (1006, 981, 978, 990, 0.038), (1013, 989, 988, 994, 0.028)), gloss)
k.obox('fender_mount', Q(812, 800), ((1, 0, -0.1), (0, 1, 0), (0.1, 0, 1)), (0.075, 0.07, 0.016), black, bevel=0.004)
for s in (LEFT, RIGHT):
    for px in (742, 772):
        k.lathe('fender_bolt', Q(px, 768, s * 0.021), (0, 0, 1), [(0, 0.0075), (0.0025, 0.0075), (0.005, 0.005), (0.0052, 0.0025), (0.003, 0.0024)], steel, sides=24)

# ---------- frame ----------
RAIL_Y = 0.088
TAPER = (1085, 890)  # the rails close in towards the head tube


def squeeze(x):
    t = min(1, max(0, (x - XZ(TAPER[0], 0)[0]) / (XZ(TAPER[1], 0)[0] - XZ(TAPER[0], 0)[0])))
    return 1 - 0.56 * (t * t * (3 - 2 * t))


CUTS = [XZ(TAPER[0] + (TAPER[1] - TAPER[0]) * i / 9, 0)[0] for i in range(10)]
G = lambda u, v: (1060 + u / 2, 860 + v / 2)  # a zoomed crop of the battery
rail = [(947, 638), (985, 630), (1035, 683), (1088, 718), (1160, 765), (1279, 813), (1340, 852), (1384, 893), (1410, 960), (1455, 1035), (1512, 1132), (1527, 1162), (1565, 1245), (1590, 1283),
        (1618, 1284), (1637, 1305), (1640, 1334), (1628, 1356), (1630, 1402), (1600, 1436), (1572, 1476), (1546, 1532), (1458, 1537), (1457, 1512), (1492, 1490), (1513, 1455), (1520, 1412), (1505, 1378), (1460, 1340),
        (1360, 1316), (1280, 1296), (1250, 1290), (1205, 1255), (1170, 1200), (1115, 1080), (1090, 1015), (1070, 960), (1056, 915), (1012, 853), (965, 806), (900, 757), (894, 728), (923, 696)]
window = [(1121, 846), (1215, 873), (1260, 905), (1310, 960), (1345, 1015), (1400, 1105), (1440, 1170), (1465, 1218), (1300, 1246), (1244, 1230), (1225, 1205), (1202, 1140), (1175, 1055), (1150, 965), (1118, 870)]
slot = [(1494, 1313), (1530, 1306), (1566, 1360), (1541, 1366)]
adj = [(1521, 1470), (1534, 1446), (1557, 1452), (1558, 1470), (1540, 1498), (1523, 1492)]
smooth = lambda pts, r: list(Polygon(pts).buffer(-r).buffer(2 * r).buffer(-r).exterior.coords)[:-1]
for s in (LEFT, RIGHT):
    ob = side('rail', smooth(rail, 5), s * RAIL_Y, 0.03, paint, holes=[smooth(window, 7), smooth(slot, 3), smooth(adj, 3)], bevel=0.008)
    k.warp(ob, lambda c: Vector((c.x, c.y * squeeze(c.x), c.z)), CUTS)
    on = lambda px, py, d=0.0: (XZ(px, py)[0], s * (0.103 * squeeze(XZ(px, py)[0]) + d), XZ(px, py)[1])
    # pressed swages: raised edges that catch the light along each spar
    k.tube('swage', [on(960, 668, -0.003), on(1030, 716, -0.003), on(1110, 755, -0.003), on(1255, 832, -0.003), on(1330, 893, -0.003)], 0.0045, paint, smooth=True)
    k.tube('swage', [on(1465, 1255, -0.003), on(1375, 1262, -0.003), on(1310, 1262, -0.003)], 0.004, paint, smooth=True)
    k.tube('swage', [on(1360, 1296, -0.003), on(1465, 1298, -0.003), on(1490, 1300, -0.003), on(1540, 1378, -0.003), on(1576, 1378, -0.003)], 0.0045, paint)
    k.weld([on(921, 716), on(985, 745), on(1050, 785), on(1118, 838)], 0.0042, paint)
    k.weld([on(1434, 1163), on(1470, 1168), on(1512, 1159)], 0.0036, paint)
    k.weld([on(1273, 1254), on(1267, 1272), on(1266, 1291)], 0.0042, paint)
    k.lathe('pivot_boss', Q(1604, 1320, s * 0.1), (0, s, 0), [(0, 0.024), (0.006, 0.024), (0.008, 0.022)], paint)
    k.bolt(XZ(1604, 1320), s * 0.108, s, 0.0125)
    k.bolt(XZ(1073, 855), s * 0.101, s, 0.0055)
k.lathe('head_tube', fork(fork_t(778), 0, -0.012), AXIS, [(0, 0.036), (0.002, 0.038), (0.02, 0.038), (0.024, 0.034), (fork_t(605) - fork_t(778) - 0.02, 0.034), (fork_t(605) - fork_t(778) - 0.016, 0.037), (fork_t(605) - fork_t(778), 0.037)], paint)
bolts([(1470, 1258), (1476, 1520), (1540, 1476)], 0.103, 0.007)
for p in ((1010, 740), (1340, 890), (1480, 1120), (1500, 1330), (1500, 1500)):
    k.cyl('crossbar', Q(*p, -0.08 * squeeze(XZ(*p)[0])), Q(*p, 0.08 * squeeze(XZ(*p)[0])), 0.012, paint)
pair('slot_back', slot, 0.081, 0.006, paint, bevel=0.001)
pair('motor_ear', [(1284, 1298), (1350, 1316), (1353, 1327), (1334, 1340), (1306, 1357), (1290, 1352), (1284, 1338)], 0.088, 0.022, paint, bevel=0.004)
bolts([(1300, 1337), (1334, 1321)], 0.099, 0.0075)
pair('shock_lug', [(1412, 955), (1448, 950), (1476, 960), (1484, 976), (1476, 992), (1462, 1000), (1470, 1050), (1440, 1010)], 0.07, 0.016, paint, bevel=0.004)
bolts([(1469, 976)], 0.078, 0.007)
pair('link_lug', [(1524, 1175), (1565, 1172), (1584, 1186), (1582, 1206), (1560, 1222), (1540, 1200)], 0.074, 0.016, paint, bevel=0.004)

# ---------- battery, controller, covers ----------
battery = [(1118, 828), (1190, 762), (1300, 742), (1372, 802), (1400, 880), (1440, 1080), (1480, 1230), (1300, 1262), (1236, 1250), (1205, 1190), (1160, 1040)]
BY = 0.076
side('battery', battery, 0, 2 * BY, matte, bevel=0.01)
batt_ribs = ((G(278, -20), G(412, 756)), (G(420, 80), G(540, 748)), (G(445, 105), G(566, 744)), (G(640, 440), G(708, 722)), (G(120, 0), G(300, 640)))
for s in (LEFT, RIGHT):
    for a_, b_ in batt_ribs:
        k.tube('rib', [Q(*a_, s * (BY + 0.001)), Q(*b_, s * (BY + 0.001))], 0.0042, black)
    k.obox('batt_latch', Q(1218, 755, s * 0.073), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.032, 0.02, 0.026), black, bevel=0.005)
    k.lathe('batt_port', Q(1218, 755, s * 0.08), (0, s, 0), [(0, 0.011), (0.006, 0.011), (0.007, 0.009), (0.003, 0.008)], dark)
side('controller', [(1064, 992), (1082, 976), (1112, 1080), (1168, 1200), (1205, 1262), (1282, 1300), (1278, 1330), (1142, 1332), (1122, 1306), (1108, 1246), (1082, 1100)], 0, 0.13, black, bevel=0.008)
for i in range(15):
    t = i / 14
    k.obox('fin', Q(1064 + 40 * t, 1000 + 232 * t), ((0.18, 0, -1), (0, 1, 0), (1, 0, 0.18)), (0.004, 0.122, 0.026), black, bevel=0.0012)
pair('controller_plate', [(1112, 1240), (1165, 1200), (1200, 1250), (1235, 1290), (1160, 1330), (1118, 1290)], 0.07, 0.01, plastic, bevel=0.003)
bolts([(1163, 1226), (1120, 1248)], 0.0755, 0.006)
k.lathe('horn', Q(1000, 912, 0), (0.75, 0, -0.55), [(0, 0.026), (0.004, 0.029), (0.014, 0.029), (0.016, 0.024), (0.022, 0.024), (0.024, 0.016)], dark)

cover = [(1082, 700), (1096, 690), (1192, 660), (1250, 662), (1345, 690), (1376, 702), (1410, 745), (1442, 786), (1434, 806), (1378, 802), (1338, 742), (1206, 724), (1110, 728), (1086, 714)]
side('cover', smooth(cover, 4), 0, 0.146, plastic, bevel=0.01)
for s in (LEFT, RIGHT):
    k.tube('cover_edge', [Q(1112, 700, s * 0.0725), Q(1196, 675, s * 0.0725), Q(1250, 676, s * 0.0725), Q(1364, 712, s * 0.0725), Q(1424, 788, s * 0.0725)], 0.0022, plastic)
bolts([(1093, 703)], 0.073, 0.008)
bat_y = 0.0734
mark(L.BADGE, (1266, 698), 0.98, -7, LEFT, bat_y, badge)
mark(L.LIGHT_BEE, (1266, 698), 0.98, -7, LEFT, bat_y + 0.0004, white)
mark(L.block('SUR-RON', 0.92, 0.12), (1270, 700), 2.75, 15, RIGHT, bat_y, white)
pair('side_box', [(1314, 838), (1322, 828), (1440, 804), (1532, 812), (1524, 832), (1430, 852), (1335, 872), (1318, 860)], 0.066, 0.03, plastic, bevel=0.007)
bolts([(1328, 846)], 0.081, 0.006)
k.lathe('lock', Q(1400, 838, -0.079), (0, -1, 0), [(0, 0.0125), (0.004, 0.0125), (0.005, 0.0115), (0.0045, 0.009)], silver)
k.obox('key_slot', Q(1400, 838, -0.0838), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.0016, 0.001, 0.008), dark, bevel=0)

# ---------- motor ----------
mx, mz = XZ(1434, 1397)
k.lathe('motor', (mx, -0.074, mz), (0, 1, 0), [(0, 0.074), (0.004, 0.08), (0.02, 0.082), (0.128, 0.082), (0.144, 0.08), (0.148, 0.074)], black, sides=72)
for i in range(44):
    a_ = math.radians(95 + i * 4.6)
    r_ = Vector((math.cos(a_), 0, math.sin(a_)))
    k.obox('motor_fin', Vector((mx, 0, mz)) + r_ * 0.084, (r_, (0, 1, 0), r_.cross(Vector((0, 1, 0)))), (0.008, 0.13, 0.0022), black, bevel=0)


def arc(r0, r1, a0, a1, n=10):
    pts = [(r1, a0 + (a1 - a0) * i / n) for i in range(n + 1)] + [(r0, a1 - (a1 - a0) * i / n) for i in range(n + 1)]
    return ([(mx + math.cos(math.radians(a)) * r, mz + math.sin(math.radians(a)) * r) for r, a in pts], [])


for s in (LEFT, RIGHT):
    at = lambda d: (mx, s * d, mz)
    for i in range(8):
        a_ = math.radians(i * 45 + 22)
        d_ = Vector((math.cos(a_), 0, math.sin(a_)))
        k.obox('case_rib', Vector(at(0.075)) + d_ * 0.056, (d_, (0, 1, 0), d_.cross(Vector((0, 1, 0)))), (0.034, 0.005, 0.003), black, bevel=0.001)
    k.lathe('cover_ring', at(0.072), (0, s, 0), [(0, 0.041), (0.009, 0.041), (0.012, 0.038), (0.0122, 0.028), (0.0115, 0.0275)], matte, sides=64)
    k.lathe('cover_cap', at(0.08), (0, s, 0), [(0, 0.0275), (0.008, 0.0265), (0.0105, 0.024), (0.0095, 0.0215), (0.0098, 0.001)], black, sides=64)
    for a0 in ((68, 98), (20, 45), (-30, -8), (110, 136), (152, 178), (190, 212)):
        k.decals([arc(0.031, 0.0355, *a0)], s * 0.0845, yellow if s == LEFT else silver)
    mark(L.block('SUR-RON', 0.9), (mx, mz), 0.0006, 0, s, 0.0902, silver, metres=True)
for i in range(3):
    k.lathe('gland', Q(1338, 1365 + i * 26, -0.066), (0, -1, 0), [(0, 0.009), (0.008, 0.009), (0.0085, 0.0075), (0.018, 0.0075), (0.019, 0.006)], silver, sides=16)
    k.tube('phase', [Q(1338, 1365 + i * 26, -0.084), Q(1318, 1360 + i * 24, -0.088), Q(1290, 1330 + i * 14, -0.07), Q(1262, 1310, -0.05)], 0.005, dark, smooth=True)
skid = [(1160, 1330), (1280, 1332), (1292, 1392), (1338, 1476), (1390, 1516), (1474, 1520), (1492, 1540), (1384, 1540), (1327, 1510), (1263, 1444)]
pair('skid', skid, 0.074, 0.006, plastic, holes=[[(1190, 1358), (1211, 1356), (1214, 1384)], [(1228, 1412), (1246, 1398), (1248, 1436)], [(1274, 1462), (1292, 1464), (1308, 1488), (1300, 1494)]], bevel=0.0022)
belly = [(1160, 1331), (1263, 1444), (1327, 1510), (1384, 1540), (1492, 1540)]
k.shell('belly', [[Q(px, py, y) for y in (-0.074, -0.03, 0.03, 0.074)] for px, py in belly], plastic, thick=0.005, subsurf=0)

# ---------- pegs and side stand ----------
for s in (LEFT, RIGHT):
    side('peg_link', [(1622, 1366), (1640, 1358), (1650, 1374), (1672, 1452), (1662, 1478), (1640, 1470), (1642, 1440)], s * 0.108, 0.013, black, bevel=0.004)
    side('peg_plate', [(1578, 1436), (1592, 1428), (1606, 1444), (1618, 1462), (1722, 1464), (1730, 1488), (1718, 1504), (1592, 1506), (1576, 1492)], s * 0.108, 0.014, black, holes=[[(1690, 1474), (1702, 1474), (1702, 1492), (1690, 1492)]], bevel=0.004)
    for p in ((1634, 1372), (1590, 1442)):
        k.bolt(XZ(*p), s * 0.114, s, 0.0075)
    c = Vector(Q(1631, 1484, s * 0.165))
    k.obox('peg', c + Vector((0, 0, 0.004)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.046, 0.085, 0.008), silver, bevel=0.003)
    k.obox('peg_core', c - Vector((0, s * 0.01, 0.006)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.018, 0.1, 0.018), silver, bevel=0.005)
    for i in range(7):
        for dx in (-0.019, 0.019):
            k.obox('peg_tooth', c + Vector((dx, s * (-0.036 + i * 0.012), 0.0115)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.006, 0.005, 0.009), silver, bevel=0.0015)
stand = [Q(1717, 1481, 0.122), Q(1790, 1464, 0.132), Q(1846, 1440, 0.136), Q(1902, 1396, 0.137), Q(1962, 1368, 0.138), Q(2070, 1326, 0.14), Q(2128, 1306, 0.14)]
k.tube('stand', stand, 0.0085, black, smooth=True)
k.sweep('stand_foot', [(Vector(Q(2118, 1312, 0.14)), 0.014, 0.018), (Vector(Q(2136, 1292, 0.14)), 0.018, 0.024), (Vector(Q(2134, 1268, 0.142)), 0.02, 0.012)], black, up=(0, 1, 0))
k.bolt(XZ(1717, 1481), 0.128, 1, 0.009)
k.coil(Q(1724, 1500, 0.118), Q(1860, 1452, 0.128), 0.0052, 0.0011, 24, silver)

# ---------- swingarm ----------
H = lambda u, v: (1680 + u / 2.1, 1180 + v / 2.1)  # a zoomed crop of the swingarm
arm = [(1618, 1288), (1710, 1250), (1800, 1214), (1820, 1205), (1848, 1206), (1870, 1219), (2013, 1318), (2137, 1390), (2242, 1466), (2340, 1497), (2318, 1549), (2237, 1535), (2132, 1490), (1918, 1413), (1728, 1340), (1660, 1334), (1622, 1350)]
hole = [(1800, 1323), (1885, 1311), (1909, 1320), (2010, 1384), (2006, 1397), (1985, 1401), (1928, 1380), (1822, 1336)]
axle_slot = [(2230, 1484), (2316, 1510), (2310, 1532), (2229, 1520)]
pair('swingarm', smooth(arm, 5), 0.096, 0.028, paint, holes=[smooth(hole, 3), smooth(axle_slot, 3)], bevel=0.008)
spar = [(1724, 1258), (1818, 1214), (1848, 1214), (1868, 1228), (2010, 1326), (2136, 1398), (2214, 1455), (2180, 1462), (2050, 1398), (1880, 1288), (1838, 1262), (1808, 1262)]
pair('arm_spar', smooth(spar, 4), 0.1085, 0.009, paint, bevel=0.004)
lower_spar = [(1760, 1340), (1920, 1399), (2050, 1448), (2140, 1482), (2160, 1472), (2000, 1408), (1928, 1390), (1816, 1346)]
k.obox('arm_bridge', Q(1836, 1240), ((1, 0, 0.1), (0, 1, 0), (-0.1, 0, 1)), (0.06, 0.17, 0.034), paint, bevel=0.01)
pair('arm_lug', [(1722, 1190), (1738, 1172), (1762, 1174), (1810, 1206), (1800, 1226), (1730, 1240)], 0.06, 0.016, paint, bevel=0.004)
ARM = 0.1134
for s in (LEFT, RIGHT):
    k.obox('axle_block', Q(2275, 1512, s * 0.108), ((0.96, 0, -0.26), (0, 1, 0), (0.26, 0, 0.96)), (0.03, 0.012, 0.028), silver, bevel=0.004)
    k.bolt(XZ(2275, 1512), s * 0.113, s, 0.0105)
    k.cyl('axle_adjuster', Q(2232, 1500, s * 0.1), Q(2262, 1508, s * 0.1), 0.0045, steel, sides=6)
mark(L.SCRIPT, (1958, 1306), 0.92, -36, LEFT, ARM, etch)
mark(L.LIGHT_BEE, (2030, 1356), 0.42, -27, LEFT, ARM, etch)
mark(L.SCRIPT, (1928, 1284), 0.92, 38, RIGHT, ARM, etch)
mark(L.LIGHT_BEE, (2010, 1343), 0.42, 41, RIGHT, ARM, etch)
art([H(*p) for p in ((668, 488), (702, 460), (1000, 597), (975, 615))], ink, 0.1104)
mark(L.block('QL4000DY-C', 0.5), (2075, 1436), 2.1, -25, LEFT, 0.1109, white)
mark(L.block('QL4000DY-C', 0.5), (2075, 1436), 2.1, 25, RIGHT, 0.1109, white)

# ---------- shock and linkage ----------
top_, bot = Vector(Q(1490, 985)), Vector(Q(1728, 1212))
along = lambda t: top_.lerp(bot, t)
sd, sl = (bot - top_).normalized(), (bot - top_).length
k.lathe('shock_head', along(-0.02), sd, [(0, 0.016), (0.005, 0.024), (0.05, 0.026), (0.055, 0.022)], black)
k.lathe('shock_body', along(0.17), sd, [(0, 0.0215), (0.08, 0.0215), (0.082, 0.0245), (0.09, 0.0245), (0.092, 0.0215), (sl * 0.45, 0.0215)], gold)
k.lathe('preload', along(0.3), sd, [(0, 0.034), (0.003, 0.037), (0.013, 0.037), (0.014, 0.033)], black, sides=18)
k.cyl('shock_shaft', along(0.6), along(0.98), 0.0075, chrome)
k.lathe('shock_foot', along(0.93), sd, [(0, 0.034), (0.006, 0.036), (0.01, 0.022), (0.03, 0.014)], black)
k.coil(along(0.345), along(0.935), 0.031, 0.0062, 6.6, spring_mat)
res_a, res_b = Vector(Q(1526, 922, 0.0)), Vector(Q(1618, 1026, 0.0))
rd = (res_b - res_a).normalized()
k.lathe('reservoir_', res_a, rd, [(0, 0.009), (0.002, 0.0115), (0.012, 0.0115), (0.014, 0.017), (0.03, 0.02), (0.032, 0.0225), (0.05, 0.0225), (0.052, 0.02), (0.085, 0.02), (0.087, 0.0225), (0.105, 0.0225), (0.108, 0.019)], gold)
k.lathe('res_band', res_a + rd * 0.055, rd, [(0, 0.0208), (0.026, 0.0208)], black)
k.sweep('res_bridge', [(along(0.02), 0.024, 0.02), (Vector(Q(1530, 965)), 0.02, 0.018), (res_a + rd * 0.03, 0.022, 0.024)], black, up=(0, 1, 0))
k.cyl('shock_eye', Q(1469, 976, -0.066), Q(1469, 976, 0.066), 0.012, black)
pair('link', smooth([(1558, 1184), (1576, 1180), (1732, 1104), (1752, 1108), (1752, 1128), (1740, 1134), (1585, 1200), (1562, 1206)], 3), 0.052, 0.012, black, bevel=0.004)
pair('rocker', smooth([(1730, 1106), (1746, 1098), (1764, 1108), (1772, 1140), (1770, 1196), (1752, 1210), (1736, 1198), (1742, 1160), (1734, 1130)], 3), 0.036, 0.014, black, bevel=0.004)
bolts([(1742, 1117)], 0.058, 0.0078)
bolts([(1752, 1192)], 0.068, 0.0078)
bolts([(1567, 1192)], 0.082, 0.009)

# ---------- drive ----------
cy = RIGHT * 0.074
c0, r0, c1, r1 = Vector(XZ(1625, 1290)), 0.03, Vector((RX, AZ)), 0.108
k.lathe('pulley', (c0.x, 0.04, c0.y), (0, 1, 0), [(0, 0.05), (0.002, 0.054), (0.022, 0.054), (0.024, 0.05), (0.02, 0.046), (0.02, 0.012)], black, sides=64)
mark(L.SCRIPT, (1622, 1224), 0.4, -4, LEFT, 0.0646, white)
k.disc('sprocket', RX, AZ, cy, r1, 0.046, silver, teeth=48, arms=6, thick=0.005, sweep_angle=0.0)
k.cyl('front_sprocket', (c0.x, cy - 0.003, c0.y), (c0.x, cy + 0.003, c0.y), r0 - 0.003, steel)
d = c1 - c0
base, off_ = math.atan2(d.y, d.x), math.acos((r0 - r1) / d.length)
path = [c0 + Vector((math.cos(a_), math.sin(a_))) * r0 for a_ in [base + off_ + (math.tau - 2 * off_) * i / 12 for i in range(13)]]
path += [c1 + Vector((math.cos(a_), math.sin(a_))) * r1 for a_ in [base - off_ + 2 * off_ * i / 40 for i in range(41)]]
path.append(path[0])
lengths = [(path[i + 1] - path[i]).length for i in range(len(path) - 1)]
total = sum(lengths)
links = int(total / 0.0127 / 2) * 2


def at_chain(v):
    for i, n in enumerate(lengths):
        if v <= n:
            return path[i].lerp(path[i + 1], v / n if n else 0)
        v -= n
    return path[-1]


for i in range(links):
    p, q = at_chain(i * total / links), at_chain((i + 1) * total / links)
    t = (q - p).normalized()
    n = Vector((-t.y, t.x))
    ang = math.atan2(t.y, t.x)
    outline = [p + Vector((math.cos(ang + a_), math.sin(ang + a_))) * 0.0052 for a_ in (math.pi * (0.5 + j / 8) for j in range(1, 8))]
    outline += [q + Vector((math.cos(ang + a_), math.sin(ang + a_))) * 0.0052 for a_ in (math.pi * (-0.5 + j / 8) for j in range(1, 8))]
    outline.insert(7, p.lerp(q, 0.5) - n * 0.0036)
    outline.append(p.lerp(q, 0.5) + n * 0.0036)
    w = 0.0062 if i % 2 else 0.0042
    for yy in (cy - w, cy + w):
        k.plate('link', [tuple(v) for v in outline], yy, 0.0014, chain_gold, bevel=0.0003)
    k.cyl('pin', (p.x, cy - 0.0078, p.y), (p.x, cy + 0.0078, p.y), 0.0021, steel, sides=10, bevel=0)
    k.cyl('roller', (p.x, cy - 0.0035, p.y), (p.x, cy + 0.0035, p.y), 0.0038, steel, sides=12, bevel=0)
k.plate('chain_guard', [R8(*p) for p in ((134, 580), (200, 576), (322, 560), (356, 566), (262, 598), (230, 638), (204, 632), (216, 600), (142, 592))], RIGHT * 0.088, 0.005, plastic,
        holes=[[R8(*p) for p in ((212, 582), (243, 579), (238, 586), (216, 587))]], bevel=0.0018)
for p in ((266, 599), (219, 630)):
    k.bolt(R8(*p), RIGHT * 0.091, RIGHT, 0.006)

# ---------- subframe, seat, tail ----------
sub = [(1392, 900), (1404, 882), (1470, 858), (1550, 835), (1610, 846), (1760, 828), (1900, 782), (2090, 696), (2110, 700), (1900, 812), (1775, 850), (1665, 958), (1524, 1080), (1502, 1092), (1485, 1076), (1492, 1052), (1600, 955), (1625, 898), (1615, 874), (1560, 868), (1420, 918), (1400, 920)]
pair('subframe', smooth(sub, 3), 0.07, 0.02, plastic, bevel=0.006)
bolts([(1407, 904), (1502, 1072)], 0.0795, 0.0085)
art([G(*p) for p in ((748, 92), (786, 46), (868, 4), (852, 34))], yellow, 0.0804)
art(LineString([G(*p) for p in ((728, 62), (752, 46), (736, 76), (728, 62))]).buffer(1), yellow, 0.0804)


def seat_section(px, top, bottom, half, crown=0.012):
    x = XZ(px, 0)[0]
    t, b = XZ(0, top)[1], XZ(0, bottom)[1]
    h = t - b
    pts = [(0, b), (half * 0.86, b), (half, b + h * 0.1), (half * 0.985, b + h * 0.55), (half * 0.84, t - crown), (half * 0.45, t - crown * 0.2), (0, t)]
    return [(x, y, z) for y, z in pts] + [(x, -y, z) for y, z in pts[-2:0:-1]]


k.loft('seat', [seat_section(*v) for v in ((1466, 742, 762, 0.022, 0.004), (1476, 726, 778, 0.036), (1521, 718, 812, 0.05), (1590, 720, 842, 0.062), (1665, 719, 847, 0.076), (1755, 705, 824, 0.092),
                                           (1840, 688, 792, 0.1), (1924, 672, 757, 0.1), (2010, 660, 720, 0.092), (2070, 655, 696, 0.076), (2098, 664, 684, 0.055, 0.004))], seat_mat)
FLAT = [(-1, 1), (-0.96, 0.5), (-0.8, 0.2), (-0.4, 0.05), (0, 0), (0.4, 0.05), (0.8, 0.2), (0.96, 0.5), (1, 1)]
fender('tail', ((1900, 772, 1905, 806, 0.088), (1990, 734, 1996, 768, 0.084), (2090, 684, 2098, 716, 0.074), (2160, 660, 2166, 684, 0.058), (2235, 642, 2238, 656, 0.034), (2278, 634, 2280, 640, 0.012)), gloss, FLAT)
k.obox('tail_lamp', Q(1793, 862), ((1, 0, 0.1), (0, 1, 0), (-0.1, 0, 1)), (0.018, 0.07, 0.03), lamp_red, bevel=0.005)
k.obox('lamp_mount', Q(1778, 852), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.014, 0.05, 0.03), plastic, bevel=0.004)
k.obox('plate_tab', Q(1777, 915), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.0018, 0.1, 0.075), silver, bevel=0.0005)
fender('hugger', ((1838, 1218, 1868, 1236, 0.05), (1856, 1170, 1890, 1196, 0.054), (1882, 1120, 1916, 1150, 0.055), (1925, 1076, 1950, 1108, 0.05), (1975, 1048, 1990, 1072, 0.034), (2016, 1034, 2020, 1040, 0.01)), gloss, FLAT)

# ---------- graphics ----------
RAIL, BATT = 0.1032, BY + 0.0005
rail_face = Polygon(rail).buffer(0).difference(Polygon(window).buffer(0)).buffer(-9)
batt_face = Polygon(window).buffer(-1)
g = lambda *pts: Polygon([G(*p) for p in pts]).buffer(0)
bar1 = g((226, 222), (347, 178), (335, 222), (238, 270))
art(batt_face, ink, BATT)
art(g((225, 185), (405, 90), (440, 305), (415, 310), (268, 400), (240, 275)).difference(bar1), yellow, BATT + 0.0004, clip=batt_face)
art(g((268, 400), (362, 545), (365, 585), (310, 640), (280, 480)), yellow, BATT + 0.0004, clip=batt_face)
art(g((430, 372), (455, 362), (520, 330), (555, 300), (600, 370), (585, 400), (655, 500), (655, 515), (565, 565), (495, 590), (410, 650), (400, 612), (482, 515)), grey, BATT + 0.0004, clip=batt_face)
art(g((340, 692), (376, 640), (382, 672)), grey, BATT + 0.0004, clip=batt_face)
art(g((360, 725), (505, 645), (525, 755), (430, 762), (385, 750)), yellow, BATT + 0.0004, clip=batt_face)
art(g((575, 610), (690, 545), (760, 632), (600, 728)), yellow, BATT + 0.0004, clip=batt_face)
art(g((500, 205), (545, 262), (515, 292)), yellow, BATT + 0.0004, clip=batt_face)

art(g((300, 25), (440, -50), (490, 10), (455, 60), (390, 50), (365, 65)), yellow, RAIL, clip=rail_face)
art(Point(G(516, 155)).buffer(17), yellow, RAIL, clip=rail_face)
art(g((540, 135), (625, 78), (638, 118), (552, 168)), yellow, RAIL, clip=rail_face)
art(g((540, 268), (680, 190), (585, 336)), grey, RAIL, clip=rail_face)
art(g((683, 192), (720, 190), (900, 520), (775, 440), (688, 495), (590, 342)), yellow, RAIL, clip=rail_face)
art(g((688, 502), (768, 456), (880, 530), (900, 590), (838, 538), (742, 594)), ink, RAIL, clip=rail_face)
art(g((60, 285), (178, 210), (182, 236)), yellow, RAIL, clip=rail_face)
art(g((76, 288), (184, 238), (200, 290), (100, 348)), ink, RAIL, clip=rail_face)
art(g((146, 458), (232, 405), (310, 645), (264, 692)), ink, RAIL, clip=rail_face)
art(g((266, 694), (308, 645), (342, 724), (310, 722)), yellow, RAIL, clip=rail_face)

# ---------- pictures ----------
k.studio(int(os.environ.get('SAMPLES', 72)))
CAMS = {
    'hero': dict(position=(2.45, 2.7, 1.1), target=(0.01, 0, 0.55), lens=74),
    'right': dict(position=(2.0, -3.05, 1.05), target=(0.0, 0, 0.55), lens=72),
    'left': dict(position=(-0.02, 4.5, 0.6), target=(-0.02, 0, 0.6), ortho=1.98, res=(1600, 1067)),
    'bars': dict(position=(1.12, 0.72, 1.36), target=(0.27, 0.0, 1.03), lens=62),
    'rider': dict(position=(-0.42, 0.42, 1.62), target=(0.27, 0.0, 1.03), lens=50),
    'fender': dict(position=(1.75, 0.95, 1.12), target=(0.5, 0, 0.8), lens=68),
    'text': dict(position=(1.55, -1.5, 0.72), target=(0.42, -0.08, 0.5), lens=62),
    'decals': dict(position=(0.25, 1.75, 0.8), target=(-0.18, 0, 0.6), lens=62),
}
for v in VIEWS:
    k.shoot(f"{OUT}/lbx2_{'green_' if GREEN else ''}{v}.png", scale=int(os.environ.get('SCALE', 100)), **CAMS[v])
