"""Sur-Ron Ultra Bee HP X (MY26, 24.5 kW) in Desert Brown, traced from a studio photo of its right side.

Usage: python ultra_bee.py <out dir> [views...]   (SAMPLES=n, SCALE=percent)
Points are pixels of that 6000 px photo. The left side comes from the matching left-hand photo through LP().

Not visible in any reference, so estimated: the inside of the battery bay, the back of the motor, the
chain's front sprocket, and widths (no straight front or rear photo was available; they are read from
three-quarter views and the 850 mm overall width).
"""
import math
import os
import sys
import bikelib as k  # loads bpy, which provides mathutils
import cockpit
import lettering as L
from mathutils import Vector
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from tracing import BOTH, LEFT, RIGHT, Trace, chain, smooth

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
VIEWS = sys.argv[2:] or ['hero']

k.reset()
rubber = k.mat('rubber', (36, 35, 35), 0.8, grain=0.25, grain_size=600)
grip_mat = k.mat('grip', (30, 30, 31), 0.7, grain=0.3)
black = k.mat('black_alu', (22, 22, 24), 0.4, 0.6, grain=0.15, grain_size=1400)
frame_mat = k.mat('frame', (130, 117, 106), 0.38, 0.7, grain=0.12, grain_size=1500)
weld_mat = k.mat('weld', (150, 138, 126), 0.34, 0.85)
gloss = k.mat('gloss', (11, 11, 12), 0.16, coat=0.7)
plastic = k.mat('plastic', (26, 26, 28), 0.5, grain=0.3)
slate = k.mat('slate', (52, 54, 59), 0.55, grain=0.3)
brace_mat = k.mat('brace', (98, 101, 108), 0.5, 0.3, grain=0.25)
dark = k.mat('dark', (12, 12, 13), 0.6)
seat_mat = k.mat('seat', (43, 42, 45), 0.75, grain=0.9, grain_size=420)
battery_mat = k.mat('battery', (27, 27, 29), 0.6, grain=0.5, grain_size=1100)
gold = k.mat('gold', (190, 158, 100), 0.26, 1.0)
bronze = k.mat('bronze', (122, 101, 72), 0.3, 1.0)
perch = k.mat('perch', (104, 98, 92), 0.34, 1.0)
copper = k.mat('copper', (166, 104, 76), 0.4, 1.0)
steel = k.mat('steel', (170, 172, 176), 0.25, 1.0)
silver = k.mat('silver', (200, 202, 204), 0.28, 1.0)
cover = k.mat('cover', (206, 208, 211), 0.36, 0.55, grain=0.1)
bar_mat = k.mat('bar', (138, 142, 146), 0.36, 1.0)
cast = k.mat('cast', (132, 137, 140), 0.38, 0.95, grain=0.15)
case = k.mat('case', (34, 34, 36), 0.5, 0.6, grain=0.35)
chain_mat = k.mat('chain', (98, 95, 92), 0.34, 1.0)
spring = k.mat('spring', (222, 224, 226), 0.3, coat=0.4)
sand = k.mat('sand', (205, 172, 122), 0.34, 0.25)
pale = k.mat('pale', (182, 168, 146), 0.4, 0.35)
white = k.mat('white', (240, 241, 242), 0.45)
ink = k.mat('ink', (24, 23, 24), 0.4)
grey = k.mat('grey', (74, 74, 78), 0.4, 0.2)
orange = k.mat('orange', (224, 92, 28), 0.45)
yellow = k.mat('yellow', (248, 206, 20), 0.42)
lime = k.mat('lime', (186, 214, 40), 0.4)
red = k.mat('red', (200, 24, 14), 0.4)
tyre_red = k.mat('tyre_red', (236, 60, 20), 0.5)
led = k.mat('led', (255, 255, 255), 0.2, emit=(235, 242, 255), strength=3)
lens = k.mat('lens', (120, 126, 134), 0.06, 0.5, coat=1.0)
smoke = k.mat('smoke', (70, 72, 77), 0.15, coat=1.0)
screen = k.mat('screen', (8, 10, 13), 0.08, coat=1.0)

# ---------- photo space ----------
# Wheel centres in the photo are (4632, 2680) and (1420, 2607), 1380 mm apart. The photo is rolled by
# about 1.6 degrees and was taken from some 9 m away, aimed near (4258, 1500).
K = 1.380 / math.hypot(4632 - 1420, 2680 - 2607)
FRONT = dict(radius=0.3285, width=0.088, rim_radius=0.256)
REAR = dict(radius=0.322, width=0.106, rim_radius=0.237)
AIM, DIST = (4258, 1500), 9.0
ROLL = math.atan2(2680 - 2607, 4632 - 1420) + math.asin((FRONT['radius'] - REAR['radius']) / 1.380)


def XZ(px, py, d=0.0):
    """Photo pixel to (x, z) for a point d metres nearer the camera than the centre plane."""
    m = (DIST - d) / DIST
    dx, dz = AIM[0] + (px - AIM[0]) * m - 1420, 2607 - AIM[1] - (py - AIM[1]) * m
    c, s = math.cos(ROLL), math.sin(ROLL)
    return ((c * dx - s * dz) * K - 0.69, (s * dx + c * dz) * K + REAR['radius'])


bike = Trace(XZ, K)
Q, side, bolts, mark, fender, Panel = bike.Q, bike.side, bike.bolts, bike.mark, bike.fender, bike.panel
LP = lambda u, v: (4632 - (u - 1300) * 0.9914, 2680 + (v - 2660) * 0.9914 - (u - 1300) * 0.0071)  # left-hand photo
crop = lambda f, *pts: [f(*p) for p in pts]
RC, FC = XZ(1420, 2607), XZ(4632, 2680)

# ---------- wheels and brakes ----------
for c, w, fl in ((FC, FRONT, 0.044), (RC, REAR, 0.042)):
    k.wheel(*c, **w, tyre_mat=rubber, rim_mat=black, spoke_mat=silver, hub_mat=black, hub_width=0.116, spokes=36, knobs=38, flange=fl)
cst = L.block('CST', 1.0, 0.45, 0.9)
k.sidewall(cst, *FC, 82, LEFT, tyre_red, height=0.012, **FRONT)
k.sidewall(cst, *RC, 8, LEFT, tyre_red, height=0.012, **REAR)
for c, w, a in ((FC, FRONT, -105), (RC, REAR, 104)):
    n = Vector((math.cos(math.radians(a)), 0, math.sin(math.radians(a))))
    k.lathe('valve', Vector((c[0], 0.004, c[1])) + n * (w['rim_radius'] - 0.028), -n, [(0, 0.004), (0.02, 0.004), (0.021, 0.003)], dark, sides=16)
k.disc('rotor_f', *FC, 0.062, 0.117, 0.047, steel, thick=0.0032)
k.disc('rotor_r', *RC, 0.064, 0.117, 0.047, steel, thick=0.0032)
for c, y in ((FC, 0.06), (RC, 0.062)):  # slotted ring that the wheel-speed sensor reads
    k.lathe('tone_ring', (c[0], y + 0.004, c[1]), (0, 1, 0), [(0, 0.04), (0.003, 0.04), (0.0035, 0.024)], black, sides=48)
    for i in range(40):
        a = i / 40 * math.tau
        n = Vector((math.cos(a), 0, math.sin(a)))
        k.obox('slot', Vector((c[0], y + 0.0073, c[1])) + n * 0.034, (n, (0, 1, 0), n.cross(Vector((0, 1, 0)))), (0.009, 0.0008, 0.0022), dark, bevel=0)


def caliper(c, y, ang):
    """Two-piston caliper; pistons and pin bosses show on the outside."""
    c, a = Vector((c[0], y, c[1])), math.radians(ang)
    along, out = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
    ax = (along, (0, 1, 0), out)
    k.obox('caliper', c, ax, (0.074, 0.044, 0.038), perch, bevel=0.012)
    k.obox('bridge', c - out * 0.018, ax, (0.05, 0.034, 0.02), perch, bevel=0.006)
    for d in (-0.018, 0.018):
        k.lathe('bore', c + along * d + Vector((0, 0.018, 0)), (0, 1, 0), [(0, 0.0165), (0.009, 0.0165), (0.011, 0.015)], perch)
        k.lathe('piston', c + along * d - Vector((0, 0.018, 0)), (0, -1, 0), [(0, 0.0145), (0.009, 0.0145), (0.0095, 0.011), (0.006, 0.0105)], copper)
        q = c + along * d * 2.35 + out * 0.004
        k.obox('ear', q, ax, (0.016, 0.018, 0.018), black, bevel=0.004)
        k.bolt((q.x, q.z), y + 0.01, 1, 0.0055)
    p = c + out * 0.018 + along * 0.012 + Vector((0, 0.012, 0))
    k.lathe('banjo', p, out, [(0, 0.0065), (0.008, 0.0065), (0.009, 0.005), (0.016, 0.005)], steel, sides=18)
    return p + out * 0.014


front_port = caliper(XZ(*LP(1558, 2690)), 0.066, 83)
rear_port = caliper(XZ(*LP(4428, 2432)), 0.068, 28)
side('caliper_bracket', crop(LP, (1360, 2640), (1430, 2600), (1540, 2590), (1560, 2610), (1500, 2650), (1470, 2700), (1500, 2780), (1480, 2800), (1450, 2790), (1420, 2730), (1370, 2710)), 0.083, 0.011, black, bevel=0.003, sides=[LEFT], r=8)
side('rear_bracket', crop(LP, (4300, 2470), (4330, 2450), (4520, 2510), (4580, 2560), (4560, 2600), (4480, 2570), (4320, 2500)), 0.078, 0.01, black, bevel=0.003, sides=[LEFT], r=6)

# ---------- fork ----------
FY = 0.1
high, low = Vector(Q((3752, 940), FY)), Vector(Q((4566, 2693), FY))
high.y = low.y = 0
AXIS = (high - low).normalized()
AHEAD = Vector((AXIS.z, 0, -AXIS.x))


def fork(t, y=0.0, ahead=0.0):
    p = low + AXIS * t + AHEAD * ahead
    return Vector((p.x, y, p.z))


t_at = lambda py: (Vector(Q((3752 + (py - 940) * 0.4645, py), FY)) - low).dot(AXIS)
tri = (AHEAD, (0, 1, 0), AXIS)
for s in BOTH:
    y = s * FY
    t0 = t_at(2085)
    up = lambda py: t_at(py) - t0
    k.cyl('stanchion', fork(0.02, y), fork(t0 + 0.01, y), 0.0215, steel)
    k.lathe('upper', fork(t0, y), AXIS, [(0, 0.0268), (0.004, 0.028), (0.03, 0.028), (0.034, 0.0268), (0.04, 0.0268), (0.044, 0.0292), (0.054, 0.0292), (0.064, 0.0262),
                                         (up(1420), 0.0262), (up(1010), 0.0262), (up(1002), 0.025), (up(880), 0.025)], gold, sides=64)
    k.lathe('wiper', fork(t0 - 0.008, y), AXIS, [(0, 0.024), (0.001, 0.0268), (0.007, 0.0268), (0.008, 0.026)], dark)
    k.lathe('ring', fork(t0 - 0.002, y), AXIS, [(0, 0.0272), (0.002, 0.0272)], silver)
    k.lathe('cap_ring', fork(t_at(882), y), AXIS, [(0, 0.024), (0.006, 0.024), (0.007, 0.0225)], dark)
    k.lathe('cap', fork(t_at(868), y), AXIS, [(0, 0.0215), (0.004, 0.0215), (0.006, 0.02), (0.0055, 0.011), (0.009, 0.0105), (0.01, 0.009)], gold, sides=20)
    k.obox('adjuster', fork(t_at(850), y), tri, (0.009, 0.034, 0.007), gold, bevel=0.002)
    for py, h, r in ((1338, 0.047, 0.0345), (900, 0.034, 0.0335)):  # clamps
        t = t_at(py)
        k.lathe('clamp', fork(t - h / 2, y), AXIS, [(0, r - 0.003), (0.003, r), (h * 0.42, r), (h * 0.46, r - 0.0014), (h * 0.54, r - 0.0014), (h * 0.58, r), (h - 0.003, r), (h, r - 0.003)], cast, sides=56)
        k.obox('clamp_arm', fork(t, s * 0.042, -0.018), tri, (0.056, 0.08, h * 0.8), cast, bevel=0.009)
        k.obox('pinch', fork(t, y - s * 0.004, -0.04), tri, (0.024, 0.026, h * 0.92), cast, bevel=0.004)
        for d in (-h * 0.27, h * 0.27):
            p = fork(t + d, 0, -0.044)
            k.bolt((p.x, p.z), y + s * 0.0085, s, 0.0045)
    guard = [(4286, 2045), (4306, 1985), (4333, 1952), (4352, 2005), (4402, 2095), (4482, 2255), (4566, 2430), (4596, 2545), (4622, 2625), (4600, 2655), (4532, 2682), (4498, 2620), (4448, 2560), (4446, 2480), (4376, 2320), (4298, 2130)]
    side('guard', guard, FY + 0.019, 0.034, gloss, bevel=0.012, sides=[s], r=10)
    lp = lambda *pts: pts
    face = FY + 0.0365
    ga = lambda pts, m, lift=0.0: side('guard_art', pts, face + lift, 0.0007, m, bevel=0, sides=[s])
    ga(smooth([(4318, 2010), (4340, 1992), (4384, 2085), (4410, 2140), (4540, 2420), (4500, 2440), (4438, 2330), (4330, 2110), (4312, 2050)], 4), grey)
    ga([(4318, 2010), (4340, 1992), (4384, 2085), (4408, 2136), (4428, 2182), (4404, 2205), (4398, 2235), (4380, 2205), (4350, 2196), (4362, 2176), (4330, 2110), (4312, 2050)], sand, 0.0006)
    if s == RIGHT:
        ga(smooth([(4326, 2072), (4368, 2054), (4406, 2140), (4400, 2166), (4366, 2168)], 5), ink, 0.0012)
        mark(L.block('SURRON', 0.7), (4362, 2090), 0.9, 25, s, face + 0.0018, yellow)
        for i in range(5):
            mark([([(-14, 0.8), (14, 0.8), (14, -0.8), (-14, -0.8)], [])], (4372 + i * 5, 2106 + i * 11), 1, 25, s, face + 0.0018, white)
    else:
        ga(smooth([(4352, 2042), (4378, 2032), (4410, 2100), (4386, 2112)], 6), ink, 0.0012)
        mark(L.block('SURRON', 0.8), (4382, 2072), 1.5, -64, s, face + 0.0018, white)
    for i in range(3):
        ga(smooth([(4446 + i * 11, 2316 + i * 23), (4490 + i * 11, 2298 + i * 23), (4496 + i * 11, 2310 + i * 23), (4452 + i * 11, 2331 + i * 23)], 3), sand, 0.0007)
    ga([(4400, 2262), (4450, 2290), (4438, 2300), (4470, 2350), (4424, 2310)], ink, 0.0007)
    # axle casting, ahead of the leg
    side('dropout', [(4505, 2640), (4600, 2640), (4650, 2634), (4690, 2660), (4696, 2706), (4672, 2744), (4632, 2756), (4560, 2776), (4530, 2740)], 0.094, 0.038, case, bevel=0.008, sides=[s], r=10)
    k.bolt(XZ(4513, 2664, 0.122), s * 0.122, s, 0.006)
    k.lathe('axle_boss', (FC[0], s * 0.106, FC[1]), (0, s, 0), [(0, 0.022), (0.011, 0.022), (0.013, 0.02), (0.0132, 0.014), (0.006, 0.0135)], case)
    k.lathe('axle_end', (FC[0], s * 0.106, FC[1]), (0, s, 0), [(0, 0.0138), (0.0125, 0.0138), (0.0135, 0.0125), (0.0135, 0.0095), (0.004, 0.009)], silver)
HEAD = -0.042
k.lathe('head_tube', fork(t_at(1262), 0, HEAD), AXIS, [(0, 0.036), (0.02, 0.036), (0.026, 0.031), (up(1000) - up(1262) - 0.024, 0.031), (up(1000) - up(1262) - 0.014, 0.037), (up(1000) - up(1262), 0.037)], frame_mat)
k.lathe('steerer', fork(t_at(1330), 0, HEAD), AXIS, [(0, 0.024), (up(880) - up(1330), 0.024)], silver)
k.lathe('head_bearing', fork(t_at(998), 0, HEAD), AXIS, [(0, 0.034), (0.005, 0.034), (0.006, 0.029), (0.014, 0.029)], dark)
k.lathe('steerer_nut', fork(t_at(882), 0, HEAD), AXIS, [(0, 0.022), (0.006, 0.022), (0.008, 0.019), (0.005, 0.012)], silver, sides=32)

# ---------- cockpit ----------
BAR = [Q((3716, 760)), Q((3716, 760), 0.052), Q((3640, 700), 0.135), Q((3560, 652), 0.225), Q((3410, 648), 0.4)]
on_bar, hose = cockpit.build(BAR, bar_mat=bar_mat, grip_mat=grip_mat, perch_mat=perch, lever_mat=silver, plastic=plastic, steel=steel, dark=dark, red=red, bar_radius=0.0125, grip_length=0.128)
c0 = Vector(BAR[0])
for s in BOTH:
    y = Vector((0, s * 0.036, 0))
    drop = (c0 - fork(t_at(885), 0, -0.012))
    k.sweep('riser', [(fork(t_at(885), s * 0.036, -0.012), 0.022, 0.034), (fork(t_at(885), s * 0.036, -0.012) + drop * 0.5, 0.018, 0.026), (c0 + y - drop * 0.12, 0.024, 0.04)], black, up=tuple(AHEAD))
    k.obox('bar_clamp', c0 + y, tri, (0.054, 0.024, 0.034), black, bevel=0.007)
    for d in (-0.02, 0.02):
        k.lathe('clamp_bolt', c0 + y + AXIS * 0.0165 + AHEAD * d, AXIS, [(0, 0.005), (0.004, 0.005), (0.005, 0.0036), (0.002, 0.003)], steel, sides=20)
    # switch cluster inboard of the grip
    h, d1 = on_bar(s * 0.235)
    k.obox('switches', h + Vector((-0.012, 0, 0.004)), (d1, Vector((1, 0, 0.3)), d1.cross(Vector((1, 0, 0.3)))), (0.036, 0.042, 0.052), plastic, bevel=0.009)
    k.obox('toggle', h + Vector((-0.036, 0, 0.012)), (d1, (1, 0, 0), (0, 0, 1)), (0.014, 0.01, 0.008), red if s < 0 else grey, bevel=0.002)
    k.obox('toggle', h + Vector((-0.036, 0, -0.008)), (d1, (1, 0, 0), (0, 0, 1)), (0.016, 0.01, 0.009), black, bevel=0.002)

# hand guards with the indicator lens underneath
GUARD = Panel({'a': (3786, 640, 0.17), 'b': (3806, 575, 0.24), 'c': (3772, 527, 0.36), 'd': (3722, 598, 0.425), 'e': (3842, 668, 0.24), 'f': (3830, 660, 0.36), 'g': (3752, 690, 0.42), 'h': (3828, 720, 0.23), 'i': (3812, 735, 0.36), 'j': (3784, 760, 0.2)},
              [('a', 'b', 'e'), ('b', 'c', 'f', 'e'), ('c', 'd', 'f'), ('d', 'g', 'f'), ('a', 'e', 'h', 'j')])
GUARD.build('hand_guard', gloss, thick=0.004)
LENS = Panel({'e': (3838, 670, 0.235), 'f': (3826, 662, 0.36), 'g': (3750, 692, 0.415), 'h': (3820, 722, 0.225), 'i': (3800, 736, 0.35), 'g2': (3756, 712, 0.4)}, [('e', 'f', 'i', 'h'), ('f', 'g', 'g2', 'i')])
LENS.build('indicator', smoke, thick=0.006)
for s in BOTH:
    k.sweep('guard_arm', [(on_bar(s * 0.17)[0], 0.016, 0.02), (Vector(Q((3740, 690), 0.19, s)), 0.016, 0.026), (Vector(Q((3815, 690), 0.23, s)), 0.02, 0.03)], plastic)

# ---------- headlight mask ----------
face_rows = [(0.0, Q((3846, 690)), Q((3848, 716), 0.056)), (0.33, Q((3922, 726)), Q((3900, 806), 0.068)), (0.66, Q((4004, 834)), Q((3985, 892), 0.07)), (1.0, Q((4076, 936)), Q((4022, 938), 0.05))]
face_rows = [(t, Vector(a), Vector(b)) for t, a, b in face_rows]


def mask(v, t):
    """A point on the mask's front: v runs across (-1 right to 1 left), t runs down it."""
    for (t0_, a0, b0), (t1_, a1, b1) in zip(face_rows, face_rows[1:]):
        if t <= t1_ + 1e-6:
            f = (t - t0_) / (t1_ - t0_)
            a, b = a0.lerp(a1, f), b0.lerp(b1, f)
            p = a.lerp(b, abs(v))
            return Vector((p.x, p.y * (1 if v >= 0 else -1), p.z))


def mask_art(shape, material, lift):
    shape = shape if hasattr(shape, 'geom_type') else Polygon(shape).buffer(0)
    for t0_, t1_ in zip(GRID[0], GRID[0][1:]):
        for lo, hi in zip(GRID[1], GRID[1][1:]):
            cell = shape.intersection(Polygon([(lo, t0_), (hi, t0_), (hi, t1_), (lo, t1_)]))
            for g in getattr(cell, 'geoms', [cell]):
                if g.geom_type != 'Polygon' or g.area < 1e-6:
                    continue
                n = (mask(hi, t0_) - mask(lo, t0_)).cross(mask(lo, t1_) - mask(lo, t0_)).normalized()
                n = n if n.x > 0 else -n
                pts = [mask(*p) + n * lift for p in list(g.exterior.coords)[:-1]]
                k.mesh('mask_art', pts, [tuple(range(len(pts)))], material, smooth=False)


GRID = ([i / 12 for i in range(13)], [i / 4 - 1 for i in range(9)])
k.shell('mask', [[mask(v, t) for v in GRID[1]] for t in GRID[0]], gloss, thick=0.002, subsurf=0)
MASK = Panel({'a': (3848, 716, 0.056), 'b': (3900, 806, 0.068), 'c': (3985, 892, 0.07), 'd': (4022, 938, 0.05), 'e': (3822, 742, 0.084), 'f': (3802, 885, 0.094), 'g': (3816, 940, 0.09), 'h': (3936, 1050, 0.076), 'i': (4024, 1094, 0.05), 'm': (3900, 940, 0.09)},
             [('a', 'e', 'f', 'b'), ('b', 'f', 'm', 'c'), ('f', 'g', 'm'), ('c', 'm', 'i', 'd'), ('g', 'h', 'm'), ('m', 'h', 'i')])
MASK.build('mask_side', gloss, thick=0.003)
mask_art([(-0.96, 0.03), (0.3, 0.03), (0.12, 0.3), (0.1, 0.62), (0.0, 0.98), (-0.94, 0.95)], sand, 0.0018)  # the graphic sits to the right only
for p in ([(-0.8, 0.08), (-0.62, 0.08), (-0.62, 0.3), (-0.8, 0.26)], [(-0.45, 0.06), (-0.22, 0.06), (-0.28, 0.42), (-0.5, 0.36)], [(-0.12, 0.2), (0.04, 0.2), (0.0, 0.62), (-0.2, 0.58)], [(-0.62, 0.22), (-0.28, 0.3), (-0.28, 0.42), (-0.62, 0.34)], [(-0.3, 0.44), (0.0, 0.5), (0.0, 0.62), (-0.3, 0.55)]):
    mask_art(p, white, 0.0024)
mask_art([(-0.94, 0.84), (-0.8, 0.8), (-0.7, 0.85), (-0.55, 0.79), (-0.4, 0.86), (-0.2, 0.8), (0.0, 0.88), (0.0, 0.93), (-0.5, 0.9), (-0.94, 0.94)], ink, 0.003)
u_, v_ = (mask(-0.2, 0.7) - mask(-0.8, 0.7)).normalized(), (mask(-0.5, 0.62) - mask(-0.5, 0.75)).normalized()
k.stamp(L.SCRIPT, mask(-0.5, 0.71) + u_.cross(v_) * 0.0034, u_, v_, 0.00055, ink)
lamp = lambda px, py, y: Vector(Q((px, py), y))
rows = [[Vector((lamp(px + 26 * (1 - abs(u) ** 2), py, 0).x, u * h_, lamp(px, py, 0).z)) for u in (-1, -0.6, 0, 0.6, 1)] for px, py, h_ in ((4018, 948, 0.052), (4030, 985, 0.054), (4030, 1050, 0.046), (4020, 1112, 0.036))]
k.shell('lamp_glass', rows, lens, thick=0.002, subsurf=1)
for py in (1000, 1068):
    k.obox('led', lamp(4058, py, 0), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.006, 0.036, 0.019), led, bevel=0.003)
for s in BOTH:
    k.obox('drl', lamp(4050, 1030, 0) + Vector((0, s * 0.03, 0)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.004, 0.004, 0.048), led, bevel=0.001)
k.obox('lamp_back', lamp(3985, 1010, 0), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.05, 0.085, 0.075), dark, bevel=0.01)
side('mask_rubber', smooth([(3852, 966), (3880, 950), (3925, 958), (3938, 980), (3925, 1004), (3880, 1010), (3856, 995)], 8), 0.09, 0.012, plastic, bevel=0.004)
side('mask_mount', smooth([(3845, 1000), (3920, 1000), (3960, 1060), (3965, 1095), (3930, 1105), (3890, 1090)], 6), 0.072, 0.008, plastic, bevel=0.002)
bolts([(3909, 1043), (3944, 1076)], 0.077, 0.005)
side('visor', [(3888, 1085), (3985, 1115), (4042, 1150), (4092, 1206), (4000, 1200), (3950, 1178), (3915, 1140)], 0, 0.11, slate, bevel=0.006, sides=[LEFT])
dc = Vector(Q((3800, 716)))
da = (Vector((0.5, 0, 0.87)), Vector((0, 1, 0)), Vector((-0.87, 0, 0.5)))
k.obox('display', dc, da, (0.055, 0.125, 0.022), plastic, bevel=0.008)
k.obox('display_glass', dc + Vector(da[2]) * 0.0112 + Vector((0, 0.012, 0)), da, (0.036, 0.08, 0.001), screen, bevel=0.0004)
k.lathe('key', dc + Vector(da[2]) * 0.01 - Vector((0, 0.045, 0)), da[2], [(0, 0.013), (0.004, 0.013), (0.005, 0.011), (0.0035, 0.008)], silver)

# hoses: front brake and wheel-speed lines run down the left leg
e, d_, f_ = hose[RIGHT]
k.tube('front_hose', [tuple(e), tuple(e + d_ * 0.03 + f_ * 0.01), Q((3830, 575), 0.03, -1), Q((3870, 640), 0.05), Q((3905, 780), 0.108), Q((3960, 1000), 0.12), Q((4060, 1240), 0.125), Q((4395, 2030), 0.122), Q((4440, 2140), 0.115),
                      Q((4490, 2350), 0.1), Q((4380, 2440), 0.082), Q((4260, 2540), 0.08), Q((4280, 2640), 0.08), tuple(front_port)], 0.003, dark, smooth=True)
k.tube('sensor_wire', [Q((3850, 620), 0.045), Q((3925, 780), 0.112), Q((3975, 1000), 0.128), Q((4075, 1240), 0.132), Q((4410, 2030), 0.13), Q((4470, 2200), 0.125), Q((4545, 2400), 0.115), Q((4640, 2490), 0.095), Q((4670, 2570), 0.075)], 0.0022, dark, smooth=True)
for p in ((4060, 1240), (4397, 2030), (4470, 2200)):
    k.obox('hose_clip', Q(p, 0.125), (AHEAD, (0, 1, 0), AXIS), (0.026, 0.02, 0.012), plastic, bevel=0.003)
e, d_, f_ = hose[LEFT]
k.tube('rear_hose', [tuple(e), tuple(e + d_ * 0.03 + f_ * 0.01), Q((3760, 800), 0.05), Q((3700, 1100), 0.05), Q((3560, 1500), 0.055), Q((3300, 1700), 0.04)], 0.003, dark, smooth=True)

# ---------- front fender ----------
FEND = Panel({
    'r0': (3980, 1202, 0.03), 'r1': (4100, 1212, 0.036), 'r2': (4205, 1254, 0.04), 'r3': (4400, 1284, 0.04), 'r4': (4562, 1304, 0.036), 'r5': (4700, 1366, 0.028), 'r6': (4900, 1466, 0.016), 'r7': (4990, 1514, 0.006),
    'c0': (4000, 1216, 0.055), 'c1': (4080, 1268, 0.066), 'c2': (4136, 1300, 0.074), 'c3': (4300, 1311, 0.076), 'c4': (4460, 1332, 0.074), 'c5': (4580, 1388, 0.068), 'c6': (4800, 1468, 0.046), 'c7': (4935, 1520, 0.02),
    'b1': (4090, 1384, 0.074), 'b2': (4185, 1386, 0.08), 'b3': (4300, 1388, 0.082), 'b4': (4440, 1398, 0.08), 'b5': (4578, 1410, 0.073), 'b6': (4780, 1470, 0.05)},
    [(f'r{i}', f'r{i + 1}', f'c{i + 1}', f'c{i}') for i in range(7)] + [(f'c{i}', f'c{i + 1}', f'b{i + 1}', f'b{i}') for i in range(1, 6)] + [('c6', 'c7', 'b6')])
FEND.build('front_fender', gloss, bevel=0.002)
ridge = [FEND.v[f'r{i}'] for i in range(8)]
k.shell('fender_top', [[Vector(Q(r[:2], r[2], -1)), Vector(Q((r[0], r[1] - 8))), Vector(Q(r[:2], r[2], 1))] for r in ridge], gloss, thick=0.003, subsurf=0)
FEND.art([(4146, 1303), (4300, 1312), (4460, 1334), (4578, 1390), (4576, 1407), (4440, 1396), (4300, 1386), (4190, 1384)], sand)
jag = lambda xs, y0, y1: [(x, y0 if i % 2 else y1) for i, x in enumerate(xs)]
FEND.art([(4170, 1352), (4200, 1366), (4240, 1360), (4262, 1372), (4300, 1356), (4316, 1366), (4336, 1360), (4352, 1372), (4376, 1366), (4398, 1380), (4418, 1378), (4440, 1395), (4300, 1386), (4190, 1384)], ink, lift=0.0014)
for s in BOTH:
    FEND.text(L.SCRIPT, (4268, 1344), 2.3, -8 if s == RIGHT else 8, s, ink, lift=0.0022)
flap = [(-1, 1), (-1, 0.55), (-0.85, 0.15), (-0.4, 0.03), (0, 0), (0.4, 0.03), (0.85, 0.15), (1, 0.55), (1, 1)]
fender('rear_flap', (((3985, 1290), (4000, 1390), 0.066), ((3900, 1400), (3920, 1470), 0.066), ((3800, 1470), (3830, 1540), 0.066), ((3720, 1560), (3748, 1610), 0.062), ((3655, 1650), (3690, 1680), 0.055), ((3628, 1690), (3650, 1698), 0.045)), gloss, flap)

# ---------- frame ----------
FRAME = [(3676, 1075), (3740, 1068), (3790, 1130), (3815, 1225), (3800, 1262), (3735, 1330), (3655, 1385), (3585, 1450), (3525, 1535), (3498, 1625), (3478, 1700), (3440, 1810), (3404, 1905), (3405, 1935), (3436, 1965), (3438, 1994), (3405, 2001), (3310, 1998),
         (3285, 2010), (3200, 2092), (3216, 2150), (3196, 2180), (3130, 2190), (3095, 2172), (3010, 2200), (2900, 2203), (2800, 2222), (2730, 2262), (2706, 2330), (2714, 2425), (2752, 2468), (2828, 2496), (2851, 2540), (2851, 2600), (2820, 2621), (2765, 2620), (2690, 2602),
         (2640, 2580), (2590, 2500), (2582, 2410), (2560, 2362), (2520, 2345), (2506, 2300), (2520, 2256), (2558, 2236), (2582, 2180), (2615, 2085), (2650, 1990), (2692, 1885), (2732, 1780), (2748, 1690), (2738, 1640), (2716, 1600), (2745, 1580), (2790, 1590), (2840, 1606), (2900, 1602),
         (3000, 1549), (3150, 1472), (3320, 1370), (3480, 1282), (3590, 1222), (3640, 1130)]
WINDOW = [(2972, 1702), (3080, 1650), (3240, 1565), (3388, 1462), (3398, 1470), (3352, 1660), (3302, 1880), (3250, 1950), (3120, 2030), (3000, 2094), (2900, 2114), (2810, 2108), (2762, 2088), (2750, 2048), (2790, 1950), (2836, 1840), (2890, 1755)]
SLOT = smooth([(2768, 2508), (2800, 2500), (2822, 2515), (2812, 2538), (2790, 2542)], 5)
side('frame', FRAME, 0.087, 0.042, frame_mat, holes=[smooth(WINDOW, 14), SLOT], bevel=0.0085, r=8)
land = Polygon(smooth(FRAME, 8)).difference(Polygon(smooth(WINDOW, 14))).buffer(-17).buffer(4)  # the raised centre of each forged beam
for g in getattr(land, 'geoms', [land]):
    if g.area > 900:
        side('frame_land', list(g.exterior.coords)[:-1], 0.1075, 0.0044, frame_mat, holes=[list(h.coords)[:-1] for h in g.interiors], bevel=0.0021)
for s in BOTH:
    fr = lambda *pts: [Q(p, 0.1095, s) for p in pts]
    k.weld(fr((3415, 1456), (3500, 1398), (3620, 1335), (3730, 1282), (3790, 1236)), 0.0045, weld_mat, pitch=0.005)
    k.weld(fr((2680, 1922), (2730, 1942), (2782, 1968)), 0.0045, weld_mat, pitch=0.005)
    k.weld(fr((2898, 2112), (2885, 2150), (2874, 2198)), 0.0045, weld_mat, pitch=0.005)
    k.weld(fr((2792, 1688), (2822, 1648), (2866, 1616)), 0.004, weld_mat, pitch=0.005)
    k.weld([Q((3706, 1058), 0.05, s), Q((3728, 1090), 0.078, s), Q((3775, 1130), 0.09, s), Q((3806, 1200), 0.09, s)], 0.005, weld_mat, pitch=0.005)
    k.lathe('pivot_boss', Q((2560, 2300), 0.104, s), (0, s, 0), [(0, 0.024), (0.006, 0.024), (0.008, 0.022), (0.0082, 0.0165), (0.004, 0.016)], frame_mat)
    k.bolt(XZ(2560, 2300, 0.108), s * 0.108, s, 0.0085)
k.obox('head_box', Q((3700, 1190)), (AHEAD, (0, 1, 0), AXIS), (0.075, 0.13, 0.1), frame_mat, bevel=0.018)
for a, b in (((3560, 1330), (3420, 1420)), ((3440, 1990), (3300, 2000)), ((2700, 2200), (2640, 2140)), ((2780, 2590), (2700, 2560))):
    k.cyl('cross_tube', Q(a, 0.07, 1), Q(a, 0.07, -1), 0.012, frame_mat)
side('brace', [(2960, 1690), (2984, 1702), (3036, 1762), (3100, 1802), (3200, 1852), (3290, 1886), (3306, 1880), (3322, 1905), (3290, 1930), (3252, 1953), (3212, 1926), (3050, 1836), (2990, 1802), (2900, 1790), (2858, 1780), (2862, 1764), (2938, 1722)], 0.105, 0.018, brace_mat, bevel=0.005,
     holes=[smooth([(2920, 1766), (2952, 1735), (2972, 1770)], 4), smooth([(3205, 1896), (3272, 1902), (3246, 1922)], 4)], r=5)
side('brace_floor', [(2915, 1770), (2952, 1728), (2978, 1775)], 0.1, 0.012, brace_mat, bevel=0.001)
side('brace_floor', [(3198, 1890), (3280, 1898), (3246, 1928)], 0.1, 0.012, brace_mat, bevel=0.001)
bolts([(2818, 2116), (3006, 2184), (3118, 2162), (3184, 2148), (2822, 2590)], 0.108, 0.007)
bolts([(2790, 2522)], 0.098, 0.009)
bolts([(3740, 1292), (3655, 1343)], 0.112, 0.0065)
side('cable_clamp', smooth([(3625, 1330), (3690, 1300), (3720, 1275), (3762, 1280), (3752, 1310), (3745, 1350), (3700, 1390), (3680, 1368), (3640, 1368)], 6), 0.105, 0.01, plastic, bevel=0.003)
side('id_plate', smooth([(3604, 1222), (3738, 1158), (3764, 1236), (3638, 1296)], 5), 0.1103, 0.0012, silver, bevel=0, sides=[RIGHT])
side('id_plate', smooth([(3610, 1224), (3735, 1164), (3759, 1234), (3641, 1290)], 4), 0.111, 0.001, ink, bevel=0, sides=[RIGHT])
for i in range(5):  # ruled lines stand in for the plate's text
    mark([([(-26, 1.2), (26, 1.2), (26, -1.2), (-26, -1.2)], [])], (3682 + i * 5, 1200 + i * 14), 1, 25, RIGHT, 0.1118, silver)
side('swap_label', smooth(crop(LP, (2614, 1370), (2640, 1370), (2736, 1430), (2736, 1498), (2716, 1500), (2612, 1385)), 5), 0.1103, 0.001, ink, bevel=0, sides=[LEFT])
mark([([(-9, 14), (9, 14), (9, -12), (0, -18), (-9, -12)], [[(-6, 11), (6, 11), (6, -10), (0, -14), (-6, -10)]])], LP(2716, 1455), 1, 0, LEFT, 0.1112, yellow)
mark([([(-14, 0), (-4, 9), (-4, 3), (8, 3), (8, -3), (-4, -3), (-4, -9)], [])], LP(2690, 1450), 0.8, 0, LEFT, 0.1112, yellow)

# ---------- battery ----------
side('battery', [(2950, 1430), (3385, 1430), (3380, 1500), (3245, 2145), (3110, 2150), (2750, 2110), (2755, 2060)], 0, 0.142, battery_mat, bevel=0.008, sides=[LEFT])
for top, bot in (((2925, 1420), (2843, 2095)), ((3040, 1420), (2950, 2100)), ((3160, 1470), (3075, 2110)), ((3275, 1480), (3190, 2140))):
    for o in (-9, 9):
        for s in BOTH:
            k.sweep('battery_rib', [(Vector(Q((top[0] + o, top[1]), 0.0715, s)), 0.0035, 0.005), (Vector(Q((bot[0] + o, bot[1]), 0.0715, s)), 0.0035, 0.005)], plastic, up=(0, 1, 0), n=6)
side('battery_lid', [(2985, 1400), (3010, 1385), (3180, 1375), (3215, 1400), (3380, 1470), (3376, 1492), (2985, 1450)], 0, 0.148, plastic, bevel=0.006, sides=[LEFT])
side('battery_foot', [(2752, 2088), (3100, 2122), (3250, 2120), (3246, 2150), (3110, 2156), (2752, 2112)], 0, 0.148, plastic, bevel=0.004, sides=[LEFT])
side('battery_drop', [(3215, 2000), (3345, 1960), (3318, 2130), (3225, 2140)], 0, 0.14, battery_mat, bevel=0.008, sides=[LEFT])
for s in BOTH:
    side('volt_label', [(3230, 2030), (3296, 2018), (3288, 2104), (3234, 2108)], 0.0708, 0.001, ink, bevel=0, sides=[s])
    side('volt_flash', [(3232, 2064), (3286, 2104), (3234, 2107)], 0.0716, 0.001, yellow, bevel=0, sides=[s])
    mark(L.block('60', 0.6), (3262, 2050), 2.4, 0, s, 0.0722, white)
k.obox('connector', Q((3240, 1385), 0.035), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.04, 0.045, 0.04), orange, bevel=0.007)
k.obox('connector', Q((3240, 1385), 0.035, RIGHT), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.034, 0.03, 0.03), plastic, bevel=0.006)

# ---------- bodywork ----------
SIDEP = Panel({'a': (2706, 1446, 0.112), 'b': (2800, 1392, 0.12), 'c': (3000, 1290, 0.124), 'd': (3062, 1268, 0.122), 'e': (3160, 1188, 0.112), 'f': (3260, 1166, 0.106), 'g': (3400, 1214, 0.108), 'h': (3522, 1262, 0.106), 'i': (3508, 1292, 0.11), 'j': (3400, 1348, 0.117), 'l': (3300, 1362, 0.121),
               'm': (3160, 1370, 0.121), 'n': (3040, 1398, 0.119), 'o': (2950, 1468, 0.115), 'p': (2918, 1526, 0.112), 'q': (2880, 1540, 0.111), 'r': (2780, 1492, 0.111), 's': (3200, 1282, 0.129), 't': (2900, 1420, 0.121)},
              [('a', 'b', 't', 'r'), ('b', 'c', 't'), ('c', 'n', 't'), ('c', 'd', 's', 'n'), ('d', 'e', 's'), ('e', 'f', 'g', 's'), ('s', 'g', 'h', 'j'), ('h', 'i', 'j'), ('s', 'j', 'l', 'm'), ('s', 'm', 'n'), ('n', 'o', 't'), ('t', 'o', 'q', 'r'), ('o', 'p', 'q')])
SIDEP.build('side_panel', gloss)
base = Polygon([(2724, 1444), (2850, 1382), (2960, 1322), (3060, 1276), (3198, 1288), (3300, 1322), (3400, 1312), (3498, 1272), (3510, 1284), (3420, 1334), (3300, 1350), (3180, 1360), (3040, 1372), (2940, 1424), (2862, 1476), (2750, 1462)]).buffer(0)
bars = [[(2896, 1338), (2966, 1362), (2896, 1444), (2868, 1444), (2918, 1378)], [(2986, 1306), (3012, 1300), (2996, 1392), (2972, 1398)], [(3030, 1290), (3060, 1290), (3046, 1370), (3020, 1376)], [(3088, 1300), (3150, 1290), (3112, 1364), (3084, 1366), (3106, 1318)],
        [(3150, 1300), (3178, 1296), (3190, 1364), (3160, 1366)], [(3226, 1292), (3252, 1300), (3300, 1356), (3262, 1358)], [(3300, 1322), (3322, 1322), (3350, 1346), (3326, 1350)], [(3366, 1316), (3388, 1314), (3418, 1336), (3392, 1342)]]
SIDEP.art(base.difference(unary_union([Polygon(b).buffer(0) for b in bars])), sand)
SIDEP.art(Polygon([(2742, 1446), (2766, 1436), (2836, 1414), (2852, 1470), (2843, 1470), (2828, 1424), (2768, 1444)]).buffer(0), white, lift=0.0014)
SIDEP.art([(3266, 1172), (3300, 1180), (3500, 1256), (3470, 1254), (3400, 1222)], sand)
diamond = smooth([(3212, 1274), (3318, 1192), (3500, 1254), (3516, 1266), (3352, 1326), (3300, 1322)], 6)
SIDEP.art(diamond, ink, lift=0.0035, thick=0.002)
SIDEP.art(LineString([(3090, 1268), (3180, 1262), (3300, 1196), (3282, 1184), (3170, 1204), (3090, 1268)]).buffer(3), plastic, lift=0.002)
for s in BOTH:
    SIDEP.text(L.EMBLEM, (3338, 1262), 23, 0, s, white, lift=0.0045)

TAILP = Panel({'a': (1590, 1238, 0.094), 'b': (1700, 1230, 0.096), 'c': (1762, 1248, 0.098), 'd': (2200, 1390, 0.114), 'e': (2332, 1440, 0.117), 'f': (2560, 1448, 0.117), 'g': (2700, 1446, 0.114), 'h': (2850, 1520, 0.112), 'i': (2916, 1570, 0.11), 'j': (2888, 1581, 0.11), 'l': (2790, 1582, 0.111),
               'm': (2650, 1522, 0.112), 'n': (2350, 1520, 0.11), 'o': (2322, 1600, 0.104), 'p': (2356, 1640, 0.102), 'q': (2330, 1652, 0.1), 'r': (2200, 1562, 0.1), 's': (2080, 1482, 0.099), 't': (2010, 1422, 0.098), 'u': (1590, 1270, 0.09)},
              [('a', 'b', 'c', 'u'), ('c', 't', 'u'), ('c', 'd', 't'), ('d', 's', 't'), ('d', 'n', 'r', 's'), ('d', 'e', 'n'), ('n', 'o', 'r'), ('o', 'p', 'q', 'r'), ('e', 'f', 'm', 'n'), ('f', 'g', 'm'), ('g', 'h', 'l', 'm'), ('h', 'i', 'j', 'l')])
TAILP.build('tail_panel', gloss)
TAILP.art(Polygon([(1640, 1252), (1762, 1254), (2196, 1394), (2332, 1450), (2560, 1458), (2690, 1458), (2744, 1500), (2728, 1522), (2352, 1514), (2316, 1568), (2230, 1556), (2090, 1470), (1960, 1390), (1800, 1330)]).buffer(0), grey)
TAILP.art([(1644, 1254), (1762, 1256), (2196, 1396), (2214, 1432), (2360, 1484), (2600, 1494), (2600, 1510), (2352, 1510), (2300, 1500), (2200, 1450), (2130, 1424), (2060, 1408), (1960, 1376), (1840, 1326), (1760, 1300)], sand, lift=0.0013)
TAILP.art([(1700, 1264), (1760, 1272), (1790, 1290), (1830, 1294), (1850, 1310), (1890, 1316), (1920, 1334), (1950, 1340), (1990, 1366), (1930, 1354), (1880, 1346), (1800, 1306)], grey, lift=0.0018)
TAILP.art([(2214, 1398), (2250, 1420), (2290, 1424), (2330, 1446), (2380, 1450), (2420, 1470), (2470, 1462), (2520, 1476), (2570, 1466), (2640, 1476), (2690, 1462), (2662, 1486), (2744, 1500), (2728, 1520), (2600, 1510), (2600, 1494), (2360, 1482), (2222, 1432)], sand, lift=0.0014)
TAILP.art(LineString([(1764, 1258), (2192, 1392), (2212, 1432), (2360, 1484), (2690, 1500), (2660, 1478), (2694, 1458)]).buffer(4, cap_style=2, join_style=2), white, lift=0.002)
TAILP.art([(2090, 1500), (2130, 1510), (2190, 1508), (2262, 1518), (2230, 1540), (2170, 1530)], sand, lift=0.0014)
word = L.ULTRA_BEE
cx_, cy_ = (word.bounds[0] + word.bounds[2]) / 2, 2.4
polys = lambda g: [([(x - cx_, y - cy_) for x, y in list(p.exterior.coords)[:-1]], [[(x - cx_, y - cy_) for x, y in list(h.coords)[:-1]] for h in p.interiors]) for p in getattr(g, 'geoms', [g])]
for s in BOTH:
    TAILP.text(polys(word.buffer(0.45, join_style=2)), (2186, 1452), 8.8, -20 if s == RIGHT else 20, s, ink, lift=0.0024)
    TAILP.text(polys(word), (2186, 1452), 8.8, -20 if s == RIGHT else 20, s, sand, lift=0.003)
bolts([(2798, 1561)], 0.114, 0.0058)
bolts([(2310, 1612)], 0.106, 0.0055)

# under-tail, with the model code
side('under_tail', [(1462, 1232), (1592, 1268), (2010, 1424), (2082, 1486), (2312, 1648), (2356, 1700), (2370, 1762), (2322, 1772), (2130, 1652), (2062, 1592), (1900, 1492), (1562, 1312), (1492, 1272)], 0.079, 0.026, slate, bevel=0.007)
k.shell('tail_floor', [[Vector(Q((px, py), 0)[:1] + (u * h_, Q((px, py))[2])) for u in (-1, 0, 1)] for px, py, h_ in ((1470, 1250, 0.07), (1900, 1480, 0.08), (2130, 1640, 0.08), (2330, 1760, 0.08))], slate, thick=0.005, subsurf=0)
for s in BOTH:
    side('code_plate', smooth([(1850, 1424), (1884, 1424), (2100, 1560), (2096, 1580), (2066, 1578), (1850, 1448)], 5), 0.0925, 0.0008, ink, bevel=0, sides=[s])
    a_ = math.radians(32)
    for word_, off, sz, m in (('QL', -100, 5.5, white), ('6000', -18, 4.4, white), ('DY', 58, 4.4, orange), ('-B', 106, 4.4, white)):
        at = (1976 + off * math.cos(a_) * (1 if s == RIGHT else -1), 1503 + off * math.sin(a_) * (1 if s == RIGHT else -1))
        if s == LEFT:
            at = (1976 - off * math.cos(a_), 1503 - off * math.sin(a_))
        mark(L.block(word_, 0.6, 0.3), at, sz, -32 if s == RIGHT else 32, s, 0.0936, m)
for p in ((1745, 1424), (1822, 1455), (2090, 1628), (2140, 1662), (2320, 1772)):
    for s in BOTH:
        k.lathe('tail_bolt', Q(p, 0.06, s), (0.35, 0, -1), [(0, 0.008), (0.012, 0.008), (0.014, 0.006)], black, sides=18)

# rear fender: a long thin wedge, light on top
R_ = [((886, 1060), (862, 1084), 0.046), ((960, 1068), (930, 1100), 0.056), ((1200, 1094), (1160, 1150), 0.068), ((1400, 1120), (1360, 1200), 0.08), ((1590, 1190), (1584, 1266), 0.092)]
rows = []
for a, b, h_ in R_:
    a, b = Vector(Q(a)), Vector(Q(b, h_))
    m = Vector(Q((0, 0)))
    rows.append([Vector((b.x, -h_, b.z)), Vector((a.x * 0.5 + b.x * 0.5, -h_ * 0.96, (a.z + b.z) / 2 + 0.004)), Vector((a.x, -h_ * 0.62, a.z)), Vector((a.x, h_ * 0.62, a.z)), Vector((a.x * 0.5 + b.x * 0.5, h_ * 0.96, (a.z + b.z) / 2 + 0.004)), Vector((b.x, h_, b.z))])
ob = k.shell('rear_fender', rows, gloss, thick=0.004, subsurf=0)
art = [[r[2] + Vector((0, 0.004, 0.0028)), r[2].lerp(r[3], 0.24) + Vector((0, 0, 0.0028))] for r in rows[1:]]
for f in (lambda v: v, lambda v: Vector((v.x, -v.y, v.z))):
    k.shell('fender_stripe', [[f(v) for v in r] for r in art], sand, thick=0.0008, subsurf=0)
    k.shell('fender_edge', [[f(r[1].lerp(r[2], t) + Vector((0, -0.0016, 0.0022))) for t in (0.25, 0.85)] for r in rows[1:]], white, thick=0.0008, subsurf=0)
k.shell('seat_base', [[Vector((Q((px, py))[0], u * h_, Q((px, py))[2])) for u in (-1, 0, 1)] for px, py, h_ in ((1400, 1140, 0.07), (1760, 1246, 0.092), (2330, 1440, 0.105), (2700, 1450, 0.105), (3160, 1210, 0.095))], plastic, thick=0.006, subsurf=0)


def seat_section(px, top, bottom, half, waist=1.0):
    x = XZ(px, 0)[0]
    t, b = Q((px, top))[2], Q((px, bottom), half)[2]
    x = Q((px, (top + bottom) / 2))[0]
    h = t - b
    crown = min(0.013, h * 0.4)
    pts = [(0, b), (half * 0.9, b), (half, b + h * 0.06), (half * 0.95, b + h * 0.5), (half * 0.84 * waist, t - crown), (half * 0.5 * waist, t - crown * 0.2), (0, t)]
    return [(x, y, z) for y, z in pts] + [(x, -y, z) for y, z in pts[-2:0:-1]]


SEAT = ((1374, 1106, 1118, 0.06), (1400, 1090, 1134, 0.07), (1480, 1088, 1160, 0.08), (1700, 1122, 1222, 0.094), (1900, 1160, 1292, 0.104), (2100, 1194, 1364, 0.112), (2330, 1220, 1434, 0.119), (2500, 1228, 1446, 0.121), (2700, 1220, 1440, 0.119, 0.96), (2850, 1196, 1362, 0.114, 0.92),
        (3000, 1164, 1282, 0.106, 0.88), (3130, 1136, 1212, 0.098, 0.86), (3230, 1120, 1168, 0.09, 0.86), (3270, 1138, 1154, 0.084))
k.loft('seat', [seat_section(*v) for v in SEAT], seat_mat)
for px in (1770, 1822):  # two pressed seams across the back of the seat
    seam = [Vector(p) for p in seat_section(px, 1131 + (px - 1770) * 0.18, 1246 + (px - 1770) * 0.35, 0.0985)]
    k.tube('seam', [tuple(p + Vector((0, 0, 0.0006))) for p in [seam[4] + Vector((0.026, 0, -0.012)), seam[5], seam[6], seam[7], seam[8] + Vector((0.026, 0, -0.012))]], 0.0016, dark, smooth=True)

# cover between seat and headstock
TANK = Panel({'a': (3244, 1184, 0.1), 'b': (3298, 1136, 0.082), 'c': (3388, 1120, 0.07), 'd': (3470, 1142, 0.076), 'e': (3548, 1176, 0.09), 'f': (3580, 1228, 0.098), 'g': (3520, 1258, 0.104), 'h': (3400, 1212, 0.106), 'c0': (3388, 1112, 0.0), 'b0': (3290, 1128, 0.0), 'd0': (3470, 1132, 0.0)},
             [('a', 'b', 'h'), ('b', 'c', 'd', 'h'), ('d', 'e', 'h'), ('e', 'f', 'g', 'h'), ('b', 'b0', 'c0', 'c'), ('c', 'c0', 'd0', 'd')])
TANK.build('tank_cover', slate)
NOSE = Panel({'a': (3450, 1136, 0.06), 'b': (3620, 1066, 0.05), 'c': (3660, 1080, 0.052), 'd': (3600, 1190, 0.086), 'e': (3560, 1200, 0.088), 'a0': (3450, 1126, 0.0), 'b0': (3620, 1056, 0.0), 'c0': (3664, 1072, 0.0)},
             [('a', 'b', 'd', 'e'), ('b', 'c', 'd'), ('a', 'a0', 'b0', 'b'), ('b', 'b0', 'c0', 'c')])
NOSE.build('nose_cover', plastic)
k.lathe('usb_cap', Q((3540, 1098)), (-0.4, 0, 1), [(0, 0.016), (0.008, 0.016), (0.01, 0.013)], plastic, sides=28)
bolts([(3538, 1197)], 0.093, 0.0075)

# ---------- rear subframe and mudguard ----------
strut = [(2316, 1572), (2340, 1540), (2376, 1530), (2606, 1524), (2680, 1560), (2740, 1580), (2772, 1602), (2764, 1628), (2732, 1630), (2690, 1612), (2596, 1570), (2500, 1586), (2440, 1598), (2430, 1616), (2442, 1748), (2504, 1826), (2628, 1948), (2624, 1984), (2592, 1998), (2560, 1980), (2386, 1794), (2368, 1742)]
side('subframe', strut, 0.092, 0.026, black, bevel=0.008, r=5)
bolts([(2747, 1609), (2598, 1971)], 0.106, 0.0075)
hug = [((2140, 1590), 0.07), ((2170, 1660), 0.07), ((2196, 1780), 0.068), ((2212, 1880), 0.066), ((2222, 2000), 0.066), ((2216, 2130), 0.064), ((2204, 2240), 0.06)]
k.shell('mudguard', [[Vector((Q(p)[0] + (0.028 if abs(u) == 1 else 0), u * h_, Q(p)[2])) for u in (-1, -0.86, 0, 0.86, 1)] for p, h_ in hug], slate, thick=0.005)
side('lock_box', smooth([(2160, 1650), (2300, 1710), (2380, 1790), (2436, 1800), (2420, 1850), (2380, 1866), (2220, 1864), (2196, 1800)], 10), 0, 0.15, plastic, bevel=0.01, sides=[LEFT])
k.lathe('seat_lock', Q((2230, 1744), 0.074, RIGHT), (0, -1, 0), [(0, 0.0125), (0.006, 0.0125), (0.008, 0.011), (0.0075, 0.0095), (0.006, 0.0092)], silver)
k.obox('lock_slot', Q((2230, 1744), 0.081, RIGHT), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.0022, 0.0012, 0.009), dark, bevel=0)

# ---------- shock and linkage ----------
top_, bot = Vector(Q((2640, 1620))), Vector(Q((2405, 2200)))
top_.y = bot.y = 0.006
sd, sl = (bot - top_).normalized(), (bot - top_).length
al = lambda t: top_.lerp(bot, t)
k.lathe('shock_head', al(-0.02), sd, [(0, 0.016), (0.006, 0.026), (0.04, 0.028), (0.046, 0.024)], black)
k.lathe('shock_body', al(0.14), sd, [(0, 0.021)] + [(0.004 + i * 0.0035, 0.021 + 0.0008 * (i % 2)) for i in range(16)] + [(0.064, 0.021), (0.066, 0.0225), (sl * 0.5, 0.0225), (sl * 0.51, 0.018)], bronze)
k.lathe('preload', al(0.13), sd, [(0, 0.03), (0.002, 0.033), (0.012, 0.033), (0.013, 0.028)], black, sides=20)
k.cyl('shock_shaft', al(0.55), al(0.97), 0.008, silver)
k.lathe('bump_stop', al(0.78), sd, [(0, 0.012), (0.006, 0.016), (0.022, 0.016), (0.026, 0.012)], bronze)
k.lathe('shock_foot', al(0.94), sd, [(0, 0.03), (0.006, 0.033), (0.01, 0.02), (0.03, 0.015)], black)
k.coil(al(0.17), al(0.95), 0.0315, 0.007, 7, spring)
ra, rb = Vector(Q((2678, 1640), 0.066, RIGHT)), Vector(Q((2556, 1888), 0.066, RIGHT))
rd, rl = (rb - ra).normalized(), (rb - ra).length
k.lathe('reservoir', ra, rd, [(0, 0.02), (0.003, 0.0235), (rl * 0.2, 0.0235), (rl * 0.21, 0.0262), (rl * 0.26, 0.0262), (rl * 0.27, 0.0244), (rl * 0.31, 0.0244), (rl * 0.32, 0.0262), (rl * 0.37, 0.0262), (rl * 0.38, 0.0246), (rl * 0.76, 0.0246), (rl * 0.77, 0.0262),
                              (rl * 0.82, 0.0262), (rl * 0.83, 0.0246), (rl * 0.86, 0.0262), (rl * 0.93, 0.0262), (rl, 0.022)], bronze, sides=56)
k.lathe('res_label', ra + rd * rl * 0.39, rd, [(0, 0.025), (rl * 0.36, 0.025)], ink, sides=56)
nrm = (Vector((0, -1, 0)))
for i in range(4):
    k.obox('res_mark', ra + rd * rl * (0.47 + i * 0.06) + nrm * 0.0249 + Vector((0.004, 0, 0)), (rd.cross(nrm), nrm, rd), (0.018, 0.001, 0.0045), yellow, bevel=0)
k.lathe('compression', ra + nrm * 0.02 + rd * 0.006, nrm, [(0, 0.0125), (0.007, 0.0125), (0.009, 0.011), (0.0085, 0.006)], bronze, sides=20)
k.sweep('res_bridge', [(al(0.03), 0.034, 0.03), (al(0.02).lerp(ra, 0.5), 0.03, 0.026), (ra + rd * 0.012, 0.034, 0.03)], black, up=tuple(sd))
side('link_arm', smooth([(2256, 2050), (2270, 2028), (2300, 2024), (2370, 2004), (2420, 2020), (2530, 2010), (2560, 2020), (2560, 2080), (2520, 2080), (2300, 2072), (2272, 2076)], 7), 0.058, 0.016, black, bevel=0.005)
side('rocker', smooth([(2258, 2050), (2280, 2028), (2300, 2050), (2300, 2084), (2345, 2150), (2350, 2200), (2320, 2212), (2290, 2190), (2268, 2110)], 8), 0.036, 0.02, frame_mat, bevel=0.005)
bolts([(2280, 2052)], 0.066, 0.009)
bolts([(2553, 2050)], 0.106, 0.009)
bolts([(2314, 2184)], 0.047, 0.009)
side('frame_lug', smooth([(2530, 2010), (2570, 1995), (2640, 1960), (2650, 2100), (2590, 2130), (2530, 2080)], 8), 0.088, 0.034, frame_mat, bevel=0.01)
side('splash', [(2370, 2150), (2470, 2160), (2570, 2150), (2580, 2240), (2430, 2250), (2390, 2220)], 0.052, 0.012, plastic, bevel=0.003)

# ---------- swingarm ----------
ARM = [(1302, 2592), (1345, 2572), (1480, 2530), (1620, 2470), (1800, 2398), (2000, 2318), (2130, 2262), (2225, 2246), (2400, 2252), (2520, 2252), (2600, 2262), (2600, 2340), (2520, 2362), (2440, 2404), (2350, 2436), (2200, 2466), (2000, 2508), (1800, 2578), (1600, 2640), (1420, 2690), (1336, 2702), (1318, 2682)]
AXLE_SLOT = smooth([(1325, 2584), (1460, 2580), (1468, 2654), (1330, 2664)], 8)
side('swingarm', ARM, 0.09, 0.03, frame_mat, holes=[AXLE_SLOT], bevel=0.009, r=6)
side('arm_ridge', [(1540, 2512), (1800, 2416), (2010, 2336), (2150, 2282), (2230, 2270), (2420, 2276), (2380, 2308), (2200, 2384), (1960, 2456), (1720, 2530), (1560, 2570)], 0.1045, 0.005, frame_mat, bevel=0.0024, r=4)
side('arm_label', [(1912, 2456), (2006, 2358), (2150, 2292), (2236, 2276), (2424, 2280), (2420, 2292), (2200, 2384), (1960, 2454)], 0.1074, 0.0008, pale, bevel=0, r=4)
for s in BOTH:
    side('arm_badge', [(1994, 2392), (2020, 2380), (2034, 2412), (2008, 2424)], 0.1084, 0.0007, ink, bevel=0, sides=[s])
    mark(L.EMBLEM, (2014, 2402), 5.5, 0, s, 0.1092, pale)
    mark(L.SCRIPT, (2084, 2386), 1.35, 13 if s == RIGHT else -13, s, 0.1084, ink)
    k.obox('axle_block', Q((1386, 2622), 0.094, s), ((1, 0, 0.2), (0, 1, 0), (-0.2, 0, 1)), (0.05, 0.03, 0.034), silver, bevel=0.004)
    k.lathe('axle_nut', (RC[0], s * 0.108, RC[1]), (0, s, 0), [(0, 0.0165), (0.008, 0.0165), (0.01, 0.0145), (0.0102, 0.009), (0.002, 0.0085)], silver, sides=6 if s == LEFT else 32)
    k.cyl('adjuster', Q((1440, 2608), 0.096, s), Q((1500, 2594), 0.096, s), 0.0042, silver)
    k.lathe('adjuster_nut', Q((1478, 2599), 0.096, s), (1, 0, 0.22), [(0, 0.0085), (0.009, 0.0085)], silver, sides=6)
k.obox('arm_bridge', Q((2280, 2340)), ((1, 0, 0.1), (0, 1, 0), (-0.1, 0, 1)), (0.075, 0.17, 0.05), frame_mat, bevel=0.012)

# ---------- motor ----------
mc = XZ(2905, 2350)
k.lathe('motor', (mc[0], -0.092, mc[1]), (0, 1, 0), [(0, 0.074), (0.004, 0.082), (0.03, 0.084), (0.15, 0.084), (0.176, 0.08), (0.18, 0.07)], case, sides=80)
for i in range(44):  # cooling fins around the drum
    a = i / 44 * math.tau
    n = Vector((math.cos(a), 0, math.sin(a)))
    k.obox('motor_fin', Vector((mc[0], 0.0, mc[1])) + n * 0.087, (n, (0, 1, 0), n.cross(Vector((0, 1, 0)))), (0.012, 0.12, 0.003), black, bevel=0.0006)
disc_ = Point(2915, 2350).buffer(128, 48).union(Polygon([(2960, 2225), (3052, 2262), (3094, 2330), (3090, 2380), (3050, 2442), (2960, 2475)])).buffer(-8).buffer(8)
side('motor_cover', list(disc_.exterior.coords)[:-1], 0.094, 0.016, cover, bevel=0.005, sides=[RIGHT])
side('cover_ring', list(Point(2905, 2350).buffer(92, 40).exterior.coords)[:-1], 0.1025, 0.003, cover, bevel=0.0014, sides=[RIGHT], holes=[list(Point(2905, 2350).buffer(72, 40).exterior.coords)[:-1]])
side('cover_wedge', [(2888, 2322), (2960, 2262), (3074, 2318), (3080, 2388), (2960, 2436), (2888, 2378)], 0.103, 0.006, cover, bevel=0.0026, sides=[RIGHT], r=8)
mark(L.SCRIPT, (2988, 2352), 1.15, 0, RIGHT, 0.1064, cast)
bolts([(2843, 2249), (2963, 2254), (3056, 2270), (2783, 2353), (2845, 2455), (2965, 2447), (3056, 2433)], 0.1025, 0.0052, [RIGHT])
lc = lambda r, cx=2985, cy=2325: crop(LP, *list(Point(cx, cy).buffer(r, 40).exterior.coords)[:-1])
side('left_case', crop(LP, *list(Point(2985, 2330).buffer(172, 40).intersection(Polygon([(2700, 2100), (3105, 2100), (3190, 2200), (3205, 2400), (3130, 2460), (3050, 2600), (2700, 2600)])).exterior.coords)[:-1]), 0.092, 0.016, case, bevel=0.005, sides=[LEFT])
side('left_dome', lc(122, 3000), 0.1015, 0.01, plastic, bevel=0.0045, sides=[LEFT])
arc = [(3040 + 74 * math.cos(a) - 14, 2340 + 74 * math.sin(a)) for a in (math.radians(d) for d in range(68, 293, 9))]
side('green_arc', crop(LP, *list(LineString(arc).buffer(6, cap_style=2).exterior.coords)[:-1]), 0.1072, 0.0016, lime, bevel=0, sides=[LEFT])
side('left_boss', crop(LP, *smooth([(2985, 2300), (3040, 2278), (3110, 2290), (3140, 2340), (3110, 2392), (3040, 2402), (2985, 2378)], 14)), 0.108, 0.006, plastic, bevel=0.0026, sides=[LEFT])
bolts([LP(2842, 2252), LP(2840, 2405), LP(3075, 2474), LP(2976, 2203)], 0.1, 0.0052, [LEFT])
for p, q in (((3066, 2215), (3140, 2190)), ((3112, 2290), (3170, 2300)), ((3122, 2348), (3180, 2350)), ((3112, 2412), (3170, 2424))):
    a, b = Vector(Q(p, 0.07, RIGHT)), Vector(Q(q, 0.07, RIGHT))
    n = (b - a).normalized()
    k.lathe('gland', a - n * 0.016, n, [(0, 0.0125), (0.006, 0.0125), (0.0065, 0.0105), (0.014, 0.0105), (0.0145, 0.0118), (0.024, 0.0118), (0.026, 0.0095)], perch, sides=12)
    k.tube('phase', [tuple(a), tuple(b), Q((q[0] + 80, q[1] - 90), 0.05, RIGHT), Q((q[0] + 150, q[1] - 200), 0.04, RIGHT)], 0.0068, orange, smooth=True)

# ---------- controller: a tall finned box ahead of the frame ----------
side('controller', [(3466, 1690), (3482, 1676), (3520, 1680), (3536, 1720), (3500, 2222), (3432, 2230), (3416, 2190), (3436, 1960)], 0, 0.166, case, bevel=0.008, sides=[LEFT])
side('controller_lid', [(3484, 1690), (3530, 1682), (3568, 1735), (3558, 1900), (3540, 2168), (3500, 2214), (3452, 2216), (3462, 1960)], 0.082, 0.02, plastic, bevel=0.007, r=6)
for i in range(23):
    side('controller_fin', [(3510, 1690), (3534, 1684), (3572, 1736), (3562, 1900), (3544, 2172), (3506, 2214)], -0.0715 + i * 0.0065, 0.0022, case, bevel=0.0005, sides=[LEFT])
bolts([(3482, 1782), (3458, 1986), (3426, 1880), (3412, 2020), (3398, 2162)], 0.094, 0.0055)
ca, cb = Vector(Q((3572, 1736))), Vector(Q((3546, 2150)))
cd = (cb - ca).normalized()
k.stamp(L.SCRIPT, ca.lerp(cb, 0.42) + Vector((0.0012, -0.05, 0)), -cd, (0, -1, 0), 0.0015, silver, thick=0.0012)

# ---------- skid plate ----------
skid = [(3392, 2180), (3416, 2190), (3424, 2236), (3452, 2246), (3442, 2338), (3418, 2392), (3282, 2510), (3050, 2620), (2886, 2622), (2888, 2602), (3040, 2530), (3140, 2452), (3310, 2316)]
side('skid', skid, 0.098, 0.016, slate, bevel=0.005, r=4)
side('skid_wing', [(3158, 2150), (3228, 2216), (3322, 2202), (3396, 2182), (3310, 2316), (3140, 2446), (3172, 2310)], 0.09, 0.008, plastic, bevel=0.002)
for f in ((3182, 2290, 3260, 2230), (3168, 2350, 3300, 2250), (3158, 2400, 3300, 2300)):
    side('wing_rib', list(LineString([f[:2], f[2:]]).buffer(3).exterior.coords)[:-1], 0.095, 0.003, plastic, bevel=0.001)
bolts([(3196, 2246)], 0.095, 0.0075)
under = [(3450, 2246), (3440, 2338), (3416, 2392), (3280, 2510), (3050, 2620), (2886, 2622)]
k.shell('skid_floor', [[Vector((Q(p)[0], u * 0.1, Q(p)[2])) for u in (-1, -0.45, 0.45, 1)] for p in under], slate, thick=0.006, subsurf=0)
for i in range(5):
    a, b = Vector(Q((3416, 2392))), Vector(Q((3280, 2510)))
    n = (b - a).normalized()
    c = a.lerp(b, 0.12 + i * 0.19)
    out_ = Vector((-n.z, 0, n.x))
    out_ = out_ if out_.z < 0 else -out_
    for s in BOTH:
        k.obox('vent', c + Vector((0, s * 0.045, 0)) + out_ * 0.003, (n, (0, 1, 0), out_), (0.006, 0.05, 0.002), dark, bevel=0.0006)

# ---------- pegs, stand, loom, horn ----------
side('peg_plate', smooth([(2590, 2398), (2620, 2396), (2640, 2430), (2652, 2500), (2680, 2560), (2664, 2584), (2630, 2580), (2560, 2540), (2520, 2510), (2560, 2470)], 8), 0.112, 0.012, black, bevel=0.004)
bolts([(2610, 2420), (2650, 2562)], 0.119, 0.0075)
for s in BOTH:
    c = Vector(Q((2556, 2478), 0.18, s))
    tilt = ((1, 0, 0), (0, 1, 0.08 * s), (0, -0.08 * s, 1))
    k.obox('peg_core', c - Vector((0, s * 0.012, 0.012)), tilt, (0.03, 0.135, 0.022), silver, bevel=0.006)
    for dx in (-0.025, 0.025):
        k.obox('peg_rail', c + Vector((dx, 0, 0)), tilt, (0.0055, 0.095, 0.012), silver, bevel=0.0015)
        for i in range(9):
            k.obox('peg_tooth', c + Vector((dx, s * (-0.043 + i * 0.0107), 0.008 + 0.08 * (-0.043 + i * 0.0107))), tilt, (0.0052, 0.0052, 0.011), silver, bevel=0.0014)
    for i in range(4):
        k.obox('peg_rung', c + Vector((0, s * (-0.044 + i * 0.0295), -0.001)), tilt, (0.05, 0.0055, 0.009), silver, bevel=0.0015)
stand = crop(LP, (3462, 2540), (3560, 2545), (3700, 2508), (3850, 2428), (4000, 2330), (4120, 2256), (4165, 2222))
k.tube('stand', [Q(p, y_) for p, y_ in zip(stand, (0.118, 0.13, 0.136, 0.138, 0.138, 0.137, 0.136))], 0.0105, black, smooth=True)
k.obox('stand_foot', Q(LP(4185, 2215), 0.137), ((0.45, 0, 0.9), (0, 1, 0), (-0.9, 0, 0.45)), (0.05, 0.034, 0.016), black, bevel=0.005)
k.bolt(XZ(*LP(3462, 2540), 0.13), 0.13, LEFT, 0.009)
side('stand_mount', crop(LP, *smooth([(3380, 2440), (3430, 2430), (3500, 2490), (3505, 2560), (3470, 2590), (3400, 2610), (3330, 2600), (3300, 2560), (3390, 2530)], 8)), 0.108, 0.018, black, bevel=0.004, sides=[LEFT])
k.coil(Q((2230, 2492), 0.1), Q((2370, 2500), 0.1), 0.0068, 0.0014, 22, silver)
loom = [Q((3800, 1290), 0.082, -1), Q((3700, 1352), 0.098, -1), Q((3620, 1420), 0.1, -1), Q((3572, 1520), 0.09, -1), Q((3545, 1600), 0.08, -1), Q((3490, 1650), 0.06, -1)]
k.tube('loom', loom, 0.0115, dark, smooth=True)
for i in range(46):  # corrugations
    v = i / 45 * (len(loom) - 1)
    a, b = Vector(loom[int(min(v, len(loom) - 2))]), Vector(loom[int(min(v, len(loom) - 2)) + 1])
    p = a.lerp(b, v - int(min(v, len(loom) - 2)))
    k.lathe('ridge', p, b - a, [(-0.0012, 0.0118), (0, 0.0126), (0.0012, 0.0118)], dark, sides=20)
hd = Vector((0.75, 0, -0.45)).normalized()
k.lathe('horn', Q((3632, 1550)), hd, [(0, 0.012), (0.006, 0.026), (0.01, 0.034), (0.018, 0.034), (0.02, 0.024), (0.028, 0.022), (0.03, 0.01)], dark, sides=48)
k.obox('horn_bracket', Q((3600, 1500)), ((0.5, 0, 0.87), (0, 1, 0), (-0.87, 0, 0.5)), (0.09, 0.02, 0.003), silver, bevel=0.001)
k.tube('rear_line', [Q(p, y_) for p, y_ in ((LP(3340, 1990), 0.07), (LP(3480, 1990), 0.08), (LP(3620, 2080), 0.088), (LP(3760, 2220), 0.098), (LP(3900, 2300), 0.11), (LP(4050, 2370), 0.106), (LP(4200, 2412), 0.09))] + [tuple(rear_port)], 0.0032, dark, smooth=True)

# ---------- drive ----------
CYL = -0.07
k.disc('sprocket', *RC, CYL, 0.108, 0.047, silver, teeth=46, arms=6, thick=0.006, sweep_angle=0.0)
fs = XZ(2640, 2292, 0.07)
k.cyl('front_sprocket', (fs[0], CYL - 0.004, fs[1]), (fs[0], CYL + 0.004, fs[1]), 0.026, steel)
chain(fs, 0.03, RC, 0.108, CYL, chain_mat, steel, pitch=0.0159)
side('chain_guard', [(1094, 2294), (1800, 2217), (1816, 2246), (1806, 2290), (1880, 2376), (1782, 2414), (1690, 2370), (1582, 2366), (1562, 2400), (1556, 2494), (1480, 2530), (1416, 2440), (1390, 2402), (1272, 2386), (1230, 2370), (1096, 2336)], 0.1, 0.009, slate, bevel=0.003, r=4, sides=[RIGHT],
     holes=[smooth([(1284, 2326), (1466, 2310), (1474, 2388), (1300, 2338)], 5), smooth([(1546, 2284), (1690, 2262), (1710, 2292), (1572, 2306)], 5)])
side('guard_lip', [(1096, 2292), (1800, 2216), (1802, 2226), (1096, 2304)], 0.082, 0.04, slate, bevel=0.002, sides=[RIGHT])
side('lower_guard', [(1590, 2640), (1652, 2620), (1702, 2700), (1788, 2690), (1830, 2600), (1870, 2566), (1945, 2544), (1950, 2610), (1862, 2740), (1810, 2802), (1640, 2850), (1610, 2836), (1652, 2750)], 0.088, 0.03, slate, bevel=0.004, r=4, sides=[RIGHT],
     holes=[smooth([(1690, 2800), (1722, 2762), (1782, 2746), (1772, 2778)], 4)])
bolts([(1806, 2378), (1502, 2492)], 0.1045, 0.0068, [RIGHT])
bolts([(1886, 2578), (1632, 2654)], 0.103, 0.0068, [RIGHT])

# ---------- pictures ----------
k.studio(int(os.environ.get('SAMPLES', 32)))
CAMS = {
    'hero': dict(position=(2.75, -3.0, 1.25), target=(0.0, 0, 0.59), lens=68),
    'left': dict(position=(2.75, 3.0, 1.25), target=(0.0, 0, 0.59), lens=68),
    'rear': dict(position=(-2.75, -2.85, 1.2), target=(-0.02, 0, 0.59), lens=68),
    'front': dict(position=(4.3, 0, 0.95), target=(0, 0, 0.62), lens=85, res=(1000, 1200)),
    'back': dict(position=(-4.3, 0, 1.0), target=(0, 0, 0.62), lens=85, res=(1000, 1200)),
    'side_l': dict(position=(0, 4.6, 0.75), target=(0, 0, 0.6), lens=72),
    'bars': dict(position=(1.35, -0.95, 1.5), target=(0.4, 0.0, 1.05), lens=58),
    'body': dict(position=(0.55, -1.9, 0.95), target=(0.08, 0, 0.7), lens=66),
    'motor': dict(position=(0.75, -1.35, 0.5), target=(0.02, 0, 0.44), lens=60),
    'match': dict(position=(0, -4.7, 0.62), target=(0, 0, 0.62), ortho=2.2, res=(1540, 960)),
}
for v in VIEWS:
    k.shoot(f'{OUT}/ultra_{v}.png', scale=int(os.environ.get('SCALE', 100)), **CAMS[v])
