"""Sur-Ron Hyper Bee X (MY26, 8 kW) in Hyper Yellow, traced from a studio photo of its right side.

Usage: python hyper_bee.py <out dir> [views...]   (SAMPLES=n, SCALE=percent)
Points are pixels of that 6004 px photo. The photo was taken from about 4 m, so XZ() also takes the
distance of a point from the bike's centre plane and removes the perspective.

Not visible in any reference, so estimated: the inside of the battery bay, the back of the motor, and the
exact path of the wiring.
"""
import math
import os
import sys
import bikelib as k  # loads bpy, which provides mathutils
import cockpit
import lettering as L
import numpy as np
from mathutils import Vector
from shapely.geometry import LineString, Polygon

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
VIEWS = sys.argv[2:] or ['hero']

k.reset()
rubber = k.mat('rubber', (24, 23, 23), 0.8, grain=0.25, grain_size=600)
grip_mat = k.mat('grip', (132, 133, 132), 0.62, grain=0.2)
black = k.mat('black_alu', (20, 20, 22), 0.4, 0.6, grain=0.15, grain_size=1400)
frame_mat = k.mat('frame', (24, 24, 26), 0.42, 0.4, grain=0.12)
gloss = k.mat('gloss', (10, 10, 11), 0.16, coat=0.7)
plastic = k.mat('plastic', (22, 22, 23), 0.5, grain=0.3)
matte = k.mat('matte', (40, 40, 42), 0.62, grain=0.35)
dark = k.mat('dark', (12, 12, 13), 0.6)
gold = k.mat('gold', (166, 128, 72), 0.27, 1.0)
bronze = k.mat('bronze', (66, 56, 44), 0.34, 1.0)
copper = k.mat('copper', (112, 80, 58), 0.42, 1.0)
perch = k.mat('perch', (118, 108, 94), 0.32, 1.0)
steel = k.mat('steel', (170, 172, 176), 0.25, 1.0)
silver = k.mat('silver', (200, 202, 204), 0.28, 1.0)
bar_mat = k.mat('bar', (112, 116, 116), 0.4, 1.0)
cast = k.mat('cast', (108, 102, 104), 0.42, 0.9, grain=0.15)
case = k.mat('case', (62, 62, 63), 0.5, 0.8, grain=0.35)
chain_mat = k.mat('chain', (96, 92, 88), 0.34, 1.0)
yellow = k.mat('yellow', (255, 214, 8), 0.24, coat=0.6)
seat_mat = k.mat('seat', (252, 220, 44), 0.6, grain=0.5, grain_size=900)
decal = k.mat('decal', (255, 220, 6), 0.42)
white = k.mat('white', (240, 241, 242), 0.45)
ink = k.mat('ink', (10, 10, 11), 0.35, coat=0.3)
grey = k.mat('grey', (120, 122, 126), 0.35, 0.5)
handle_mat = k.mat('handle', (78, 80, 83), 0.6, grain=0.3)
red = k.mat('red', (200, 24, 14), 0.4)
tyre_red = k.mat('tyre_red', (236, 60, 20), 0.5)
led = k.mat('led', (255, 255, 255), 0.2, emit=(235, 242, 255), strength=3)
screen = k.mat('screen', (8, 10, 13), 0.08, coat=1.0)

# ---------- photo space ----------
K = 0.3024e-3  # metres per pixel on the centre plane (1035 mm wheelbase)
CX, CY, DIST = 3007, 650, 4.0  # where the camera pointed, and how far away it stood
GROUND = 3467


def XZ(px, py, d=0.0):
    """Photo pixel to (x, z) for a point d metres nearer the camera than the centre plane."""
    m = (DIST - d) / DIST
    return ((CX + (px - CX) * m - 2988) * K, (GROUND - (CY + (py - CY) * m)) * K)


def Q(p, y=0.0, s=1):
    """Pixel to a 3D point y metres out from the middle, on the left (s=1) or right (s=-1)."""
    x, z = XZ(*p, abs(y))
    return (x, y * s, z)


# zoomed crops the points were read from
A = lambda u, v: (2900 + u * 1.5, 400 + v * 1.5)  # front end
M = lambda u, v: (1300 + u * 1.625, 950 + v * 1.625)  # middle
E = lambda u, v: (500 + u * 1.46667, 1900 + v * 1.46667)  # rear wheel
W = lambda u, v: (3800 + u * 1.15385, 1900 + v * 1.15385)  # front wheel
crop = lambda f, pts: [f(*p) for p in pts]
LEFT, RIGHT = 1, -1
BOTH = (LEFT, RIGHT)
smooth = lambda pts, r: list(Polygon(pts).buffer(-r).buffer(2 * r).buffer(-r).exterior.coords)[:-1]


def side(name, pts, y, thick, material, holes=(), bevel=0.004, sides=BOTH, r=0):
    pts = smooth(pts, r) if r else pts
    d = y + thick / 2
    for s in sides:
        k.plate(name, [XZ(*p, d) for p in pts], s * y, thick, material, holes=[[XZ(*p, d) for p in (smooth(h, r) if r else h)] for h in holes], bevel=bevel)


def bolts(points, y, r=0.006, sides=BOTH):
    for p in points:
        for s in sides:
            k.bolt(XZ(*p, y), s * y, s, r)


def mark(polys, at, scale, angle, s, y, material):
    """Lettering centred on a pixel. scale is in pixels, the angle in degrees as read from side s."""
    a = math.radians(angle)
    right = Vector((-s, 0, 0))
    u = right * math.cos(a) + Vector((0, 0, math.sin(a)))
    v = -right * math.sin(a) + Vector((0, 0, math.cos(a)))
    k.stamp(polys, Q(at, y, s), u, v, scale * K, material)


# ---------- faceted bodywork ----------
class Panel:
    """Bodywork as flat facets. Vertices are (px, py, y); artwork is wrapped over the same facets."""

    def __init__(self, verts, faces):
        self.v = verts
        self.tris = [(f[0], f[i], f[i + 1]) for f in faces for i in range(1, len(f) - 1)]

    def build(self, name, material, thick=0.004, bevel=0.0025):
        keys = list(self.v)
        for s in BOTH:
            pts = [Q(self.v[n][:2], self.v[n][2], s) for n in keys]
            tris = []
            for t in self.tris:
                t = [keys.index(n) for n in t]
                n_ = (Vector(pts[t[1]]) - Vector(pts[t[0]])).cross(Vector(pts[t[2]]) - Vector(pts[t[0]]))
                tris.append(t if n_.y * s > 0 else t[::-1])
            ob = k.mesh(name, pts, tris, material)
            ob.data.set_sharp_from_angle(angle=math.radians(14))
            sol = ob.modifiers.new('solid', 'SOLIDIFY')
            sol.thickness, sol.offset = thick, -1
            bev = ob.modifiers.new('bevel', 'BEVEL')
            bev.width, bev.segments, bev.limit_method, bev.angle_limit = bevel, 3, 'ANGLE', math.radians(14)

    def art(self, shape, material, lift=0.0009, thick=0.0006, sides=BOTH):
        shape = shape if hasattr(shape, 'geom_type') else Polygon(shape).buffer(0)
        for t in self.tris:
            c = np.array([[*self.v[n][:2], 1] for n in t], float)
            if abs(np.linalg.det(c)) < 1:
                continue
            plane = np.linalg.solve(c, np.array([self.v[n][2] for n in t], float))
            if np.hypot(*plane[:2]) > 1.6 * K:  # nearly edge-on in the photo, so artwork would smear
                continue
            piece = shape.intersection(Polygon([self.v[n][:2] for n in t]).buffer(0.6))
            for g in getattr(piece, 'geoms', [piece]):
                if g.geom_type != 'Polygon' or g.area < 3:
                    continue
                for s in sides:
                    f = lambda ring: [Q(p[:2], float(plane @ (p[0], p[1], 1)) + lift, s) for p in list(ring.coords)[:-1]]
                    outer = f(g.exterior)
                    if not g.interiors:
                        n_ = sum(((Vector(a) - Vector(outer[0])).cross(Vector(b) - Vector(outer[0])) for a, b in zip(outer[1:], outer[2:])), Vector())
                        order = range(len(outer)) if n_.y * s > 0 else range(len(outer) - 1, -1, -1)
                        k.mesh('graphic', outer, [tuple(order)], material, smooth=False)
                    else:
                        o = Vector(outer[0])
                        ya = plane[:2] / K
                        n_ = Vector((-ya[0], s, ya[1])).normalized()
                        u = Vector((-s, 0, 0))
                        u = (u - n_ * u.dot(n_)).normalized()
                        v = n_.cross(u)
                        flat = lambda ring: [((Vector(p) - o).dot(u), (Vector(p) - o).dot(v)) for p in f(ring)]
                        k.stamp([(flat(g.exterior), [flat(i) for i in g.interiors])], o, u, v, 1, material, thick=0.0003)

    def text(self, polys, at, scale, angle, s, material, lift=0.0016):
        """Lettering wrapped over the facets, readable from side s."""
        a = math.radians(angle)
        out = []
        for o, hs in polys:
            f = lambda pts: [(at[0] - s * scale * (u * math.cos(a) - v * math.sin(a)), at[1] - scale * (u * math.sin(a) + v * math.cos(a))) for u, v in pts]
            out.append(Polygon(f(o), [f(h) for h in hs]).buffer(0))
        for p in out:
            self.art(p, material, lift=lift, sides=[s])


# ---------- wheels and brakes ----------
FC, RC = XZ(4700, 2683), XZ(1277, 2752)
FRONT = dict(radius=0.2365, width=0.074, rim_radius=0.182)
REAR = dict(radius=0.2165, width=0.08, rim_radius=0.159)
RC = (RC[0], REAR['radius'])
FC = (FC[0], FRONT['radius'])
for c, w in ((FC, FRONT), (RC, REAR)):
    k.wheel(*c, **w, tyre_mat=rubber, rim_mat=black, spoke_mat=silver, hub_mat=copper, hub_width=0.096, spokes=28, knobs=30, flange=0.037)
cst = L.block('CST', 1.0, 0.45, 0.9)
for s in BOTH:
    k.sidewall(cst, *FC, 178, s, tyre_red, **FRONT)
    k.sidewall(cst, *RC, -28 if s == LEFT else 178, s, tyre_red, **REAR)

k.lathe('valve', (FC[0], 0.004, FC[1] - 0.158), (0, 0, 1), [(0, 0.004), (0.02, 0.004), (0.021, 0.003)], dark, sides=16)
k.disc('rotor_f', *FC, 0.05, 0.088, 0.044, steel, thick=0.0028)
k.disc('rotor_r', *RC, 0.052, 0.079, 0.044, steel, thick=0.0028)


def caliper(c, y, ang, material):
    c, a = Vector((c[0], y, c[1])), math.radians(ang)
    along, out = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
    ax = (along, (0, 1, 0), out)
    k.obox('caliper', c, ax, (0.05, 0.034, 0.034), material, bevel=0.011)
    k.obox('bridge', c - out * 0.014, ax, (0.032, 0.028, 0.02), material, bevel=0.006)
    k.lathe('bore_rim', c + Vector((0, 0.013, 0)), (0, 1, 0), [(0, 0.0165), (0.0065, 0.0165), (0.008, 0.015)], material)
    k.lathe('bore', c + Vector((0, 0.015, 0)), (0, 1, 0), [(0, 0.0135), (0.008, 0.0135), (0.009, 0.012), (0.0085, 0.008), (0.006, 0.0075)], dark)
    for d in (-0.03, 0.03):
        q = c + along * d - out * 0.006
        k.obox('ear', q, ax, (0.014, 0.013, 0.015), material, bevel=0.004)
        k.bolt((q.x, q.z), y + 0.0075, 1, 0.0042)


caliper((FC[0] - 0.083, FC[1] + 0.008), 0.054, 100, perch)
caliper((RC[0] + 0.052, RC[1] + 0.058), 0.057, 48, perch)
k.obox('rear_bracket', (RC[0] + 0.036, 0.066, RC[1] + 0.034), ((0.7, 0, 0.7), (0, 1, 0), (-0.7, 0, 0.7)), (0.075, 0.008, 0.026), black, bevel=0.003)

# ---------- fork ----------
FY = 0.078
high, low = Vector(Q((3718, 850), FY)), Vector(Q((4605, 2733), FY))
high.y = low.y = 0
AXIS = (high - low).normalized()
AHEAD = Vector((AXIS.z, 0, -AXIS.x))
FORK = (high - low).length


def fork(t, y=0.0, ahead=0.0):
    p = low + AXIS * t + AHEAD * ahead
    return (p.x, y, p.z)


t_at = lambda py: (XZ(0, py, FY)[1] - low.z) / AXIS.z
for s in BOTH:
    y = s * FY
    k.cyl('lower', fork(0.012, y), fork(t_at(2070), y), 0.0165, black)
    t0 = t_at(2085)
    up = lambda py: t_at(py) - t0
    k.lathe('upper', fork(t0, y), AXIS, [(0, 0.0222), (0.022, 0.0222), (0.024, 0.0212), (0.034, 0.0212), (0.036, 0.0225), (0.044, 0.0225), (0.05, 0.0212), (0.056, 0.0212), (0.06, 0.0187),
                                         (up(1450), 0.0187), (up(1345), 0.0187), (up(1338), 0.0198), (up(1000), 0.0198), (up(990), 0.0212), (up(872), 0.0212)], gold, sides=56)
    for i in range(3):
        k.lathe('groove', fork(t_at(935 - i * 22), y), AXIS, [(0, 0.0215), (0.0012, 0.0215)], bronze, sides=56)
    k.lathe('wiper', fork(t0 - 0.008, y), AXIS, [(0, 0.019), (0.001, 0.0226), (0.007, 0.0226), (0.009, 0.021)], dark)
    k.lathe('ring', fork(t0 - 0.001, y), AXIS, [(0, 0.0229), (0.0015, 0.0229)], silver)
    # cap: knurled gold adjuster in a black ring
    k.lathe('cap_ring', fork(t_at(872), y), AXIS, [(0, 0.0206), (0.004, 0.0206), (0.005, 0.0195)], dark)
    k.lathe('cap', fork(t_at(862), y), AXIS, [(0, 0.0195), (0.007, 0.0195), (0.009, 0.018), (0.0085, 0.009), (0.011, 0.0085), (0.012, 0.007)], bronze, sides=20)
    # clamps
    for py, h, r in ((1442, 0.036, 0.0262), (962, 0.02, 0.0262)):
        t = t_at(py)
        k.lathe('clamp', fork(t - h / 2, y), AXIS, [(0, r - 0.002), (0.002, r), (h - 0.002, r), (h, r - 0.002)], cast)
        k.obox('clamp_arm', fork(t, s * 0.036, -0.012), (AHEAD, (0, 1, 0), AXIS), (0.042, 0.064, h * 0.78), cast, bevel=0.006)
        k.obox('pinch', fork(t, y, -0.028), (AHEAD, (0, 1, 0), AXIS), (0.018, 0.02, h * 0.92), cast, bevel=0.003)
        for d in ((-0.01, 0.01) if h > 0.03 else (0,)):
            p = fork(t + d, 0, -0.03)
            k.bolt((p[0], p[2]), y + s * 0.0095, s, 0.0036)
    # leg guard, its grey artwork, and the axle casting
    guard = crop(W, ((489, 118), (532, 70), (546, 92), (586, 212), (655, 345), (722, 480), (772, 590), (772, 632), (738, 708), (700, 690), (655, 622), (562, 492), (520, 432), (541, 335), (500, 200)))
    side('guard', guard, 0.0855, 0.029, gloss, bevel=0.0095, sides=[s], r=7)
    art_ = crop(W, ((586, 322), (612, 340), (700, 510), (757, 612), (750, 640), (640, 520), (556, 440), (556, 398)))
    side('guard_art', art_, 0.1003, 0.0006, grey, bevel=0, sides=[s], r=3)
    for i in range(4):
        side('guard_stripe', crop(W, ((586 + i * 15, 412), (594 + i * 15, 412), (600 + i * 15, 470 + i * 12), (592 + i * 15, 470 + i * 12))), 0.1007, 0.0005, ink, bevel=0, sides=[s], r=2)
    mark(L.block('HB', 0.8), W(705, 562), 9, -58 if s == RIGHT else 58, s, 0.101, ink)
    side('dropout', crop(W, ((650, 670), (690, 676), (742, 702), (776, 668), (830, 664), (858, 692), (856, 742), (838, 776), (812, 780), (788, 760), (716, 775), (692, 770))), 0.079, 0.034, cast, bevel=0.007, sides=[s], r=4)
    k.bolt(XZ(*W(712, 673), 0.1), s * 0.1, s, 0.005)
    k.lathe('axle_cap', (FC[0], s * 0.094, FC[1]), (0, s, 0), [(0, 0.0135), (0.005, 0.0135), (0.007, 0.0115), (0.0065, 0.0075), (0.003, 0.007)], dark)
side('caliper_mount', [(4320, 2590), (4400, 2570), (4470, 2640), (4560, 2650), (4600, 2700), (4560, 2760), (4480, 2730), (4440, 2800), (4380, 2790), (4420, 2690)], 0.071, 0.012, cast, bevel=0.004, sides=[LEFT], r=8)
HEAD = -0.03
k.lathe('steerer', fork(t_at(1500), 0, HEAD), AXIS, [(0, 0.018), (0.014, 0.022), (0.02, 0.022)], cast)
k.lathe('head_tube', fork(t_at(1395), 0, HEAD), AXIS, [(0, 0.029), (0.012, 0.029), (0.015, 0.025), (t_at(1040) - t_at(1395) - 0.014, 0.025), (t_at(1040) - t_at(1395) - 0.012, 0.028), (t_at(1040) - t_at(1395), 0.028)], frame_mat)
k.lathe('steerer_nut', fork(t_at(935), 0, HEAD + 0.008), AXIS, [(0, 0.016), (0.008, 0.016), (0.01, 0.012), (0.016, 0.011)], silver, sides=24)

# ---------- cockpit ----------
BAR = [Q((3735, 775), 0.0), Q((3735, 775), 0.036), Q((3630, 690), 0.115), Q((3480, 628), 0.19), Q((3357, 647), 0.336)]
on_bar, hose = cockpit.build(BAR, bar_mat=bar_mat, grip_mat=grip_mat, perch_mat=perch, lever_mat=silver, plastic=plastic, steel=steel, dark=dark, red=red)
c0 = Vector(BAR[0])
for s in BOTH:
    y = Vector((0, s * 0.024, 0))
    k.obox('riser', c0 + y - AXIS * 0.03 - AHEAD * 0.004, (AHEAD, (0, 1, 0), AXIS), (0.028, 0.017, 0.055), black, bevel=0.004)
    k.obox('bar_clamp', c0 + y, (AHEAD, (0, 1, 0), AXIS), (0.044, 0.018, 0.028), black, bevel=0.006)
    for d in (-0.016, 0.016):
        k.lathe('clamp_bolt', c0 + y + AXIS * 0.0135 + AHEAD * d, AXIS, [(0, 0.0042), (0.003, 0.0042), (0.004, 0.003), (0.002, 0.0024)], steel, sides=20)
e, d_, f_ = hose[RIGHT]  # front brake: arcs over the plate, then down the left leg to the caliper
k.tube('front_hose', [tuple(e), tuple(e + d_ * 0.025 + f_ * 0.006), Q((3800, 510), 0.035, -1), Q((3845, 492), 0.02), Q((3885, 600), 0.068), Q((3912, 800), 0.086), Q((3990, 1150), 0.098), Q((4170, 1530), 0.102), Q((4330, 1900), 0.1),
                      Q((4350, 2150), 0.094), Q((4290, 2400), 0.075), Q((4290, 2500), 0.07), Q((4330, 2600), 0.066)], 0.0028, dark, smooth=True)
e, d_, f_ = hose[LEFT]
k.tube('rear_hose', [tuple(e), tuple(e + d_ * 0.03 + f_ * 0.01), Q((3790, 740), 0.045), Q((3790, 900), 0.04), Q((3760, 1150), 0.042), Q((3600, 1330), 0.05), Q((3400, 1420), 0.05)], 0.0028, dark, smooth=True)

# number plate with display on top and a light bar at the bottom
dc = Vector(Q((3822, 745)))
da = (AXIS * 0.75 - AHEAD * 0.55, Vector((0, 1, 0)), AXIS * 0.55 + AHEAD * 0.75)
k.obox('display', dc, da, (0.03, 0.082, 0.022), gloss, bevel=0.006)
k.obox('display_glass', dc + Vector(da[2]).normalized() * 0.0006 + Vector(da[0]).normalized() * 0.0155, da, (0.001, 0.07, 0.017), screen, bevel=0.0004)
PLATE = Panel({
    'c1': (3868, 795, 0), 'c2': (4010, 978, 0), 'c3': (4122, 1150, 0), 'c4': (4172, 1235, 0),
    'f1': (3866, 797, 0.066), 'f2': (4006, 984, 0.068), 'f3': (4116, 1156, 0.062), 'f4': (4186, 1268, 0.04),
    'b1': (3818, 828, 0.083), 'b2': (3882, 1000, 0.09), 'b3': (3962, 1180, 0.092), 'b4': (4000, 1255, 0.088), 'b5': (4092, 1382, 0.064)},
    [('c1', 'f1', 'f2', 'c2'), ('c2', 'f2', 'f3', 'c3'), ('c3', 'f3', 'f4', 'c4'), ('f1', 'b1', 'b2', 'f2'), ('f2', 'b2', 'b3', 'f3'), ('f3', 'b3', 'b4', 'f4'), ('f4', 'b4', 'b5')])
PLATE.build('number_plate', gloss)
front = [[Vector(Q(PLATE.v[n][:2], PLATE.v[n][2])) for n in ('c1', 'f1')], [Vector(Q(PLATE.v[n][:2], PLATE.v[n][2])) for n in ('c2', 'f2')], [Vector(Q(PLATE.v[n][:2], PLATE.v[n][2])) for n in ('c3', 'f3')], [Vector(Q(PLATE.v[n][:2], PLATE.v[n][2])) for n in ('c4', 'f4')]]
k.shell('plate_front', [[Vector((f.x + 0.0022, u * f.y * 0.97, f.z + 0.0012)) for u in (-1, -0.33, 0.33, 1)] for c, f in front], gloss, thick=0.0025, subsurf=0)
PLATE.art(crop(A, ((657, 314), (722, 428), (806, 498), (858, 577), (836, 566), (722, 472), (690, 400))), decal)
PLATE.art(crop(A, ((654, 306), (662, 312), (732, 398), (815, 500), (861, 577), (856, 578), (806, 500), (722, 428))), white, lift=0.0013)
for s in BOTH:
    PLATE.text(L.SCRIPT, A(766, 480), 1.75, -31 if s == RIGHT else 31, s, ink)
n = (Vector(Q((4122, 1150))) - Vector(Q((4010, 978)))).normalized()
out_ = Vector((-n.z, 0, n.x))
lp = Vector(Q((4140, 1180)))
k.obox('light_bezel', lp + out_ * 0.001, (n, (0, 1, 0), out_), (0.024, 0.06, 0.008), dark, bevel=0.004)
k.obox('light', lp + out_ * 0.0045, (n, (0, 1, 0), out_), (0.011, 0.045, 0.004), led, bevel=0.002)
k.stamp(L.block('SURRON', 0.9), Vector(Q((4075, 1078))) + out_ * 0.0015, (0, 1, 0), -n, 0.0008, grey)

# ---------- fenders ----------
SECTION = [(-1, 1), (-1, 0.6), (-0.93, 0.36), (-0.6, 0.12), (-0.42, 0.1), (-0.2, 0), (0.2, 0), (0.42, 0.1), (0.6, 0.12), (0.93, 0.36), (1, 0.6), (1, 1)]


def fender(name, stations, material, section=SECTION, thick=0.003, subsurf=1):
    rows = []
    for a, b, half in stations:
        a, b = Vector(Q(a, 0)), Vector(Q(b, half))
        b.y = 0
        rows.append([(a + (b - a) * d) + Vector((0, u * half, 0)) for u, d in section])
    ob = k.shell(name, rows, material, thick=thick, subsurf=subsurf)
    if not subsurf:
        ob.data.set_sharp_from_angle(angle=math.radians(16))
        b = ob.modifiers.new('bevel', 'BEVEL')
        b.width, b.segments, b.limit_method, b.angle_limit = 0.002, 3, 'ANGLE', math.radians(16)
    return ob


fender('front_fender', (((5190, 1548), (5162, 1584), 0.016), ((5170, 1535), (5140, 1582), 0.026), ((5030, 1468), (5010, 1560), 0.04), ((4895, 1404), (4902, 1534), 0.053), ((4870, 1393), (4870, 1526), 0.055), ((4690, 1317), (4660, 1468), 0.063),
                        ((4660, 1311), (4630, 1466), 0.064), ((4480, 1295), (4470, 1486), 0.066), ((4330, 1284), (4330, 1507), 0.066), ((4190, 1276), (4130, 1534), 0.06), ((4150, 1300), (4100, 1530), 0.054)), yellow, subsurf=0)
FLAP = [(-1, 1), (-1, 0.5), (-0.85, 0.15), (-0.4, 0.03), (0, 0), (0.4, 0.03), (0.85, 0.15), (1, 0.5), (1, 1)]
fender('fender_flap', (((4060, 1430), (4030, 1540), 0.05), ((3950, 1510), (3930, 1625), 0.055), ((3830, 1620), (3820, 1715), 0.056), ((3720, 1715), (3745, 1775), 0.05), ((3660, 1770), (3690, 1790), 0.038)), yellow, FLAP)
k.obox('fender_mount', Q((4060, 1400)), (AHEAD, (0, 1, 0), AXIS), (0.06, 0.06, 0.02), cast, bevel=0.005)

# ---------- side panels ----------
TAIL = Panel({'a': (956, 1116, 0.034), 'b': (1556, 1165, 0.084), 'c': (1900, 1290, 0.1), 'd': (2525, 1516, 0.117), 'e': (2290, 1592, 0.103), 'f': (2342, 1684, 0.09), 'g': (2118, 1656, 0.082),
              'h': (1604, 1366, 0.074), 'i': (1250, 1228, 0.054)},
             [('a', 'b', 'i'), ('b', 'h', 'i'), ('b', 'c', 'h'), ('c', 'e', 'g', 'h'), ('c', 'd', 'e'), ('e', 'f', 'g'), ('d', 'f', 'e')])
TAIL.build('tail_panel', gloss)
TAIL.art(crop(M, ((198, 214), (200, 208), (606, 342), (540, 342), (470, 315), (212, 234))), decal)
TAIL.art(crop(M, ((194, 205), (207, 203), (686, 338), (680, 343), (606, 342), (200, 208))), white)
TAIL.art([(1030, 1121), (1300, 1146), (1550, 1162), (1640, 1215), (1706, 1252), (1480, 1204), (1250, 1160)], decal)
TAIL.art([(1030, 1123), (1250, 1160), (1480, 1204), (1706, 1252), (1640, 1244), (1450, 1206), (1200, 1160)], white)

SHROUD = Panel({'1': (2332, 1624, 0.098), '2': (2519, 1520, 0.118), '3': (2941, 1418, 0.126), '4': (3063, 1350, 0.118), '5': (3400, 1326, 0.1), '6': (3418, 1332, 0.1), '7': (3850, 1510, 0.082), '8': (3936, 1626, 0.088),
                '9': (3752, 1616, 0.146), '10': (3193, 1374, 0.138), '11': (3480, 1450, 0.147), '12': (3315, 1692, 0.147), '13': (2358, 1676, 0.096), '14': (2852, 1512, 0.138)},
               [('1', '2', '14', '13'), ('2', '3', '14'), ('3', '4', '10', '14'), ('4', '5', '10'), ('5', '6', '11', '10'), ('6', '7', '11'), ('7', '8', '11'), ('8', '9', '11'), ('10', '11', '9'),
                ('14', '10', '9', '12'), ('13', '14', '12'), ('9', '8', '12')])
SHROUD.build('shroud', gloss)
SHROUD.art(crop(M, ((952, 322), (946, 345), (964, 364), (1190, 424), (1234, 447), (1194, 443), (806, 366))), decal)
SHROUD.art(crop(M, ((800, 368), (806, 362), (1194, 441), (1241, 447), (1236, 454), (1195, 453))), white, lift=0.0012)
SHROUD.art(crop(A, ((353, 627), (490, 673), (455, 696), (575, 745), (624, 788), (686, 814), (660, 812), (396, 694))), decal)
SHROUD.art(crop(A, ((345, 622), (354, 627), (397, 692), (662, 811), (686, 816), (640, 815), (385, 703))), white, lift=0.0012)
for s in BOTH:
    for word, at in (('HYPER', (505, 728)), ('BEE', (567, 764))):
        SHROUD.text(L.block(word, 0.4, 0.15), A(*at), 5.6, -32 if s == RIGHT else 32, s, ink)
# soft knee pad, its moulded ribs and the emblem
pad = smooth(crop(M, ((950, 344), (988, 312), (1172, 270), (1200, 280), (1430, 395), (1452, 416), (1440, 438), (1384, 445), (966, 362))), 8)
SHROUD.art(pad, ink, lift=0.001)
SHROUD.art(Polygon(pad).buffer(-14), matte, lift=0.0024)
rib = lambda *p: LineString(crop(M, p)).buffer(5)
for r_ in (rib((982, 345), (1168, 285), (1215, 300), (1260, 345), (1236, 402), (1088, 370), (982, 345)), rib((1040, 330), (1088, 370)), rib((1105, 306), (1150, 382)), rib((1088, 370), (1168, 285)), rib((1150, 382), (1215, 300)), rib((1045, 330), (1250, 348))):
    SHROUD.art(r_, plastic, lift=0.0036)
for e_ in (((1282, 372), (1274, 392), (1290, 398), (1284, 412)), ((1300, 366), (1292, 386), (1310, 392), (1300, 410))):
    SHROUD.art(LineString(crop(M, e_)).buffer(5, cap_style=2, join_style=2), dark, lift=0.0037)

WING = Panel({'a': (3936, 1630, 0.086), 'b': (3800, 1728, 0.094), 'c': (3440, 1842, 0.112), 'd': (3120, 2014, 0.098), 'e': (2803, 2014, 0.082), 'f': (3240, 1752, 0.138), 'g': (3315, 1694, 0.146), 'h': (3560, 1728, 0.139)},
             [('a', 'g', 'h'), ('g', 'f', 'h'), ('h', 'b', 'a'), ('h', 'c', 'b'), ('h', 'f', 'c'), ('f', 'd', 'c'), ('f', 'e', 'd')])
WING.build('wing', gloss)
WING.art(crop(A, ((445, 891), (664, 849), (640, 870), (560, 900), (358, 959))), decal)
WING.art(crop(A, ((440, 890), (667, 844), (665, 850), (447, 895))), white, lift=0.0013)
WING.art(crop(A, ((268, 911), (432, 887), (376, 930))), decal)
WING.art(crop(A, ((240, 907), (431, 883), (434, 889), (268, 912))), white, lift=0.0013)
bolts([M(1015, 623)], 0.096, 0.0055)

# ---------- seat and tail ----------


def seat_section(px, top, bottom, half, waist=1.0):
    x = XZ(px, 0)[0]
    t, b = XZ(0, top)[1], XZ(0, bottom, half)[1]
    h = t - b
    crown = min(0.014, h * 0.4)
    pts = [(0, b), (half * 0.9, b), (half, b + h * 0.06), (half * 0.93, b + h * 0.5), (half * 0.78 * waist, t - crown), (half * 0.45 * waist, t - crown * 0.25), (0, t)]
    return [(x, y, z) for y, z in pts] + [(x, -y, z) for y, z in pts[-2:0:-1]]


k.loft('seat', [seat_section(*v) for v in ((1556, 1150, 1172, 0.07), (1590, 1142, 1200, 0.08), (1714, 1146, 1256, 0.092), (1900, 1160, 1322, 0.102), (2100, 1172, 1386, 0.11), (2330, 1186, 1462, 0.119), (2500, 1188, 1512, 0.124, 0.95),
                                           (2640, 1180, 1498, 0.126, 0.9), (2790, 1160, 1452, 0.124, 0.84), (2850, 1172, 1436, 0.122, 0.82), (2940, 1240, 1412, 0.119, 0.84), (3010, 1300, 1392, 0.116, 0.9), (3032, 1335, 1376, 0.112))], seat_mat)
deck = lambda px, py, half: [Q((px, py), 0)[0:1] + (u * half, Q((px, py), 0)[2] + (0.004 if abs(u) < 0.5 else 0)) for u in (-1, -0.45, 0, 0.45, 1)]
k.shell('tail_deck', [deck(954, 1112, 0.03), deck(1000, 1112, 0.036), deck(1250, 1128, 0.056), deck(1560, 1156, 0.084), deck(1640, 1180, 0.086)], gloss, thick=0.004, subsurf=1)
k.shell('tail_under', [deck(1000, 1132, 0.03), deck(1250, 1222, 0.05), deck(1604, 1360, 0.07), deck(1900, 1520, 0.074), deck(2110, 1645, 0.076)], plastic, thick=0.004, subsurf=1)
k.shell('hugger', [[(x, u * h_, z) for u in (-1, -0.8, 0, 0.8, 1) for x, z in [XZ(px + (26 if abs(u) == 1 else 0), py)]] for px, py, h_ in
                   ((2190, 1640, 0.05), (2150, 1740, 0.044), (2085, 1880, 0.04), (2030, 2060, 0.04), (2002, 2220, 0.041), (1998, 2360, 0.042))], plastic, thick=0.005)

# ---------- battery ----------
side('battery', crop(M, ((930, 262), (1020, 236), (1290, 232), (1310, 260), (1240, 480), (900, 480))), 0, 0.142, matte, bevel=0.005, sides=[LEFT])
side('battery_top', crop(M, ((965, 240), (1000, 186), (1070, 172), (1240, 190), (1296, 208), (1300, 240))), 0, 0.108, matte, bevel=0.006, sides=[LEFT])
for s in BOTH:
    side('battery_rail', crop(M, ((1010, 222), (1290, 212), (1296, 226), (1012, 236))), 0.058, 0.012, plastic, bevel=0.002, sides=[s])
side('battery_cap', crop(M, ((948, 142), (966, 120), (1088, 90), (1104, 94), (1108, 106), (1050, 150), (960, 158))), 0, 0.104, plastic, bevel=0.01, sides=[LEFT])
h_pts = crop(M, ((1000, 170), (1048, 152), (1108, 110), (1165, 104), (1215, 116), (1240, 145), (1262, 180), (1290, 196)))
k.sweep('handle', [(Vector(Q(p)), w_, 0.014) for p, w_ in zip(h_pts, (0.09, 0.088, 0.078, 0.07, 0.07, 0.076, 0.086, 0.09))], handle_mat, up=(0, 0, 1), n=16)
for s in BOTH:
    k.obox('battery_label', Q(M(1160, 178), 0.045, s), ((1, 0, -0.1), (0, 1, 0), (0.1, 0, 1)), (0.06, 0.02, 0.004), yellow, bevel=0.001)
k.lathe('lock_knob', Q(A(408, 520)), (-0.15, 0, 1), [(0, 0.014), (0.008, 0.014), (0.01, 0.0185), (0.024, 0.0195), (0.027, 0.017)], plastic, sides=12)
k.obox('lock_base', Q(A(400, 545)), ((1, 0, 0.1), (0, 1, 0), (-0.1, 0, 1)), (0.055, 0.05, 0.014), plastic, bevel=0.005)

# ---------- frame ----------
spar = crop(M, ((852, 462), (978, 458), (986, 492), (930, 545), (912, 590), (905, 640), (855, 830), (862, 872), (885, 905), (900, 985), (955, 1012), (958, 1046), (900, 1056), (832, 1004), (782, 985), (764, 900), (800, 745), (856, 540)))
side('spar', spar, 0.079, 0.032, frame_mat, bevel=0.009, r=9)
for s in BOTH:
    k.tube('cradle', k.rounded([Q(p, 0.07, s) for p in crop(M, ((1300, 520), (1222, 800), (1150, 1026), (930, 1036)))], 0.05), 0.0125, frame_mat, res=8)
    k.tube('subframe', [Q(M(600, 448), 0.066, s), Q(M(806, 618), 0.066, s)], 0.0105, frame_mat)
    k.tube('top_rail', [Q(M(610, 420), 0.066, s), Q(M(860, 440), 0.07, s), Q(M(1300, 260), 0.05, s), Q((3700, 1200), 0.026, s)], 0.014, frame_mat)
    k.lathe('pivot_boss', Q(M(810, 915), 0.092, s), (0, s, 0), [(0, 0.021), (0.005, 0.021), (0.007, 0.019)], frame_mat)
    k.bolt(XZ(*M(810, 915), 0.099), s * 0.099, s, 0.011)
    k.weld([Q(p, 0.0955, s) for p in crop(M, ((982, 460), (990, 476), (992, 492)))], 0.004, frame_mat)
    k.weld([Q(p, 0.0955, s) for p in crop(M, ((922, 540), (915, 565), (918, 590)))], 0.004, frame_mat)
side('gusset', crop(A, ((345, 612), (400, 568), (455, 512), (545, 486), (585, 530), (600, 600), (520, 640), (486, 662), (430, 650))), 0.036, 0.016, frame_mat, bevel=0.004, r=5)
side('gusset_pad', crop(A, ((445, 540), (505, 508), (520, 555), (468, 585))), 0.0455, 0.003, plastic, bevel=0.001, r=3)
bolts([A(435, 585), A(530, 525)], 0.045, 0.0058)
k.tube('down_tube', [Q((3760, 1310)), Q((3560, 1500)), Q((3420, 1900))], 0.02, frame_mat)
side('seat_bracket', crop(M, ((786, 450), (830, 448), (836, 500), (828, 592), (802, 566), (782, 532))), 0.05, 0.007, cast, bevel=0.002, holes=[crop(M, ((800, 482), (814, 476), (816, 502), (806, 516)))], r=3)
bolts([M(800, 457), M(796, 538), M(826, 580)], 0.054, 0.0058)
side('motor_mount', crop(M, ((1000, 640), (1115, 655), (1235, 712), (1330, 728), (1348, 742), (1200, 745), (1150, 720), (960, 722), (905, 705), (880, 690), (905, 640))), 0.058, 0.014, plastic, bevel=0.004, r=5)
bolts([M(892, 729), M(1341, 735)], 0.082, 0.006)
side('bay', crop(M, ((890, 470), (1250, 470), (1240, 720), (960, 715), (900, 640))), 0, 0.1, dark, bevel=0.006, sides=[LEFT])
bolts([M(745, 946), M(825, 1020)], 0.098, 0.006)

# belly guard: side frames and a slatted front
guard_ = crop(M, ((1122, 708), (1290, 714), (1338, 738), (1336, 852), (1192, 1052), (1146, 1076), (1122, 1072), (1236, 880), (1212, 792)))
side('belly_side', guard_, 0.076, 0.014, plastic, holes=[crop(M, ((1232, 744), (1284, 750), (1270, 846), (1228, 800)))], bevel=0.004, r=5)
for (a, b) in zip(crop(M, ((1338, 742), (1336, 852), (1192, 1052), (1146, 1076))), crop(M, ((1336, 852), (1192, 1052), (1146, 1076), (892, 1076)))):
    k.shell('belly', [[Q(p, 0)[0:1] + (u * 0.074,) + Q(p, 0)[2:] for u in (-1, -0.4, 0.4, 1)] for p in (a, b)], plastic, thick=0.005, subsurf=0)
for i in range(5):
    p = Vector(Q(M(1320 - i * 26, 878 + i * 36)))
    for s in BOTH:
        k.obox('vent', p + Vector((0.0025, s * 0.033, -0.0018)), ((0.58, 0, 0.81), (0, 1, 0), (0.81, 0, -0.58)), (0.0055, 0.045, 0.004), dark, bevel=0.001)

# finned controller ahead of the frame
side('controller', crop(M, ((1362, 536), (1404, 532), (1410, 545), (1382, 788), (1368, 804), (1336, 800), (1332, 730), (1350, 610))), 0, 0.136, case, bevel=0.006, sides=[LEFT])
ca, cb = Vector(Q(M(1410, 545))), Vector(Q(M(1382, 788)))
cd = (cb - ca).normalized()
cn = Vector((-cd.z, 0, cd.x))
for i in range(17):  # chevron fins
    for s in BOTH:
        c = ca.lerp(cb, (i + 0.9) / 18.5) + Vector((0, s * 0.031, 0)) + cn * 0.002
        t_ = (Vector((0, s, 0)) + cd * 0.55).normalized()
        k.obox('fin', c, (t_, cn.cross(t_), cn), (0.058, 0.0024, 0.008), case, bevel=0.0006)
k.stamp(L.SCRIPT, ca.lerp(cb, 0.14) + Vector((0, -0.024, 0)) + cn * 0.0068, (0, 1, 0), -cd, 0.00062, silver)
side('label', crop(M, ((1286, 560), (1330, 568), (1300, 672), (1254, 660))), 0.082, 0.0008, ink, bevel=0, r=2)

# ---------- motor: lengthways, with bronze cooling fins ----------
mx0, mz = XZ(*M(920, 876), 0.02)
mx1 = XZ(*M(1140, 876), 0.02)[0]
span = mx1 - mx0
k.lathe('motor', (mx0, 0, mz), (1, 0, 0), [(0, 0.045), (0.004, 0.058), (span * 0.1, 0.066), (span * 0.32, 0.067), (span * 0.33, 0.061), (span * 0.77, 0.061), (span * 0.78, 0.066), (span * 0.94, 0.064), (span, 0.05)], case, sides=64)
for i in range(64):
    a_ = i / 64 * math.tau
    n_ = Vector((0, math.cos(a_), math.sin(a_)))
    k.obox('bronze_fin', Vector((mx0 + span * 0.55, 0, mz)) + n_ * 0.0635, ((1, 0, 0), n_.cross(Vector((1, 0, 0))), n_), (span * 0.44, 0.0026, 0.0085), bronze, bevel=0.0005)
for i in range(18):
    a_ = (i + 0.5) / 18 * math.tau
    n_ = Vector((0, math.cos(a_), math.sin(a_)))
    k.obox('case_rib', Vector((mx0 + span * 0.15, 0, mz)) + n_ * 0.064, ((1, 0, 0), n_.cross(Vector((1, 0, 0))), n_), (span * 0.26, 0.007, 0.009), case, bevel=0.002)
for x_ in (0.27, 0.84):
    for a_ in (0.0, math.pi):
        k.bolt((mx0 + span * x_, mz), 0.068 * math.cos(a_), 1 if a_ == 0 else -1, 0.0042)
gx, gz = XZ(*M(860, 890), 0.04)
k.lathe('gearbox', (gx, -0.066, gz), (0, 1, 0), [(0, 0.03), (0.004, 0.042), (0.03, 0.05), (0.1, 0.05), (0.128, 0.042), (0.132, 0.03)], black, sides=48)
k.lathe('gear_neck', (gx, 0, mz), (1, 0, 0), [(0, 0.046), (mx0 - gx, 0.05), (mx0 - gx + 0.004, 0.044)], black)
for i in range(3):
    k.lathe('gland', Q(M(1118, 778 + i * 40), 0.052, RIGHT), (0.5, -0.8, 0), [(0, 0.0065), (0.006, 0.0065), (0.0065, 0.0052), (0.014, 0.0052)], bronze, sides=14)
    k.tube('phase', [Q(M(1140, 778 + i * 40), 0.06, RIGHT), Q(M(1175, 760 + i * 32), 0.06, RIGHT), Q(M(1220, 720 + i * 14), 0.04, RIGHT)], 0.0042, red if i == 0 else dark, smooth=True)

# ---------- pegs and side stand ----------
side('peg_plate', crop(M, ((730, 935), (752, 930), (768, 960), (780, 1000), (822, 1002), (840, 1018), (826, 1036), (776, 1036), (724, 1020), (716, 990))), 0.09, 0.012, black, bevel=0.003, r=4)
for s in BOTH:
    c = Vector(Q(M(745, 1020), 0.165, s))
    k.obox('peg', c, ((1, 0, 0), (0, 1, -0.06 * s), (0, 0.06 * s, 1)), (0.042, 0.092, 0.008), silver, bevel=0.003)
    k.obox('peg_core', c - Vector((0, s * 0.012, 0.009)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.018, 0.1, 0.018), silver, bevel=0.005)
    for i in range(8):
        for dx in (-0.017, 0.017):
            k.obox('peg_tooth', c + Vector((dx, s * (-0.04 + i * 0.0114), 0.007)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (0.006, 0.0045, 0.008), silver, bevel=0.0013)
k.tube('stand', [Q(p, y_) for p, y_ in (((2560, 2640), 0.108), ((2440, 2640), 0.118), ((2280, 2540), 0.122), ((2100, 2370), 0.124), ((2020, 2290), 0.124))], 0.0072, black, smooth=True)
k.sweep('stand_foot', [(Vector(Q((2030, 2300), 0.124)), 0.012, 0.014), (Vector(Q((2000, 2255), 0.125)), 0.016, 0.022), (Vector(Q((2000, 2215), 0.127)), 0.018, 0.01)], black, up=(0, 1, 0))
k.bolt(XZ(2560, 2640, 0.115), 0.115, 1, 0.0065)
k.coil(Q(E(1155, 488), 0.06, RIGHT), Q(E(1250, 465), 0.06, RIGHT), 0.0048, 0.0011, 18, silver)

# ---------- swingarm ----------
arm = crop(E, ((1120, 330), (1368, 318), (1440, 330), (1470, 365), (1440, 400), (1368, 442), (1210, 468), (1000, 522), (832, 566), (655, 616), (585, 640), (472, 668), (446, 660), (434, 636), (436, 592), (520, 580), (640, 546), (850, 440), (1000, 386), (1082, 346)))
hole = crop(E, ((1002, 456), (1100, 396), (1184, 401), (1200, 412), (1156, 450), (1012, 468)))
slot = crop(E, ((458, 600), (545, 582), (580, 600), (578, 636), (470, 658), (458, 645)))
side('swingarm', arm, 0.079, 0.024, frame_mat, holes=[hole, slot], bevel=0.007, r=6)
side('arm_ridge', crop(E, ((640, 552), (850, 446), (1002, 392), (1090, 350), (1120, 338), (1100, 362), (1000, 428), (860, 500), (700, 562), (650, 580))), 0.0905, 0.005, frame_mat, bevel=0.0022, r=3)
k.obox('arm_bridge', Q((2150, 2430)), ((1, 0, 0.1), (0, 1, 0), (-0.1, 0, 1)), (0.06, 0.15, 0.036), frame_mat, bevel=0.01)
for s in BOTH:
    k.obox('axle_block', (RC[0], s * 0.083, RC[1]), ((0.98, 0, 0.2), (0, 1, 0), (-0.2, 0, 0.98)), (0.034, 0.02, 0.022), silver, bevel=0.003)
    k.bolt(RC, s * 0.0925, s, 0.0085)
    mark(L.block('QL2000DY-2', 0.52, 0.3), E(884, 512), 5.2, 15 if s == RIGHT else -15, s, 0.0916, grey)

# ---------- shock ----------
top_, bot = Vector(Q(M(772, 560))), Vector(Q(M(455, 878)))
sd, sl = (bot - top_).normalized(), (bot - top_).length
al = lambda t: top_.lerp(bot, t)
k.lathe('shock_head', al(-0.02), sd, [(0, 0.013), (0.004, 0.02), (0.03, 0.021), (0.034, 0.018)], black)
k.lathe('shock_body', al(0.08), sd, [(0, 0.0165)] + [(0.004 + i * 0.0035, 0.0165 + 0.0008 * (i % 2)) for i in range(14)] + [(0.056, 0.0165), (0.058, 0.0185), (sl * 0.46, 0.0185), (sl * 0.47, 0.016)], bronze)
k.lathe('preload', al(0.06), sd, [(0, 0.024), (0.002, 0.026), (0.009, 0.026), (0.01, 0.022)], black, sides=20)
k.cyl('shock_shaft', al(0.5), al(0.95), 0.006, silver)
k.lathe('shock_foot', al(0.9), sd, [(0, 0.024), (0.005, 0.026), (0.008, 0.016), (0.026, 0.011)], black)
k.coil(al(0.1), al(0.91), 0.0235, 0.0052, 7.2, bronze)
ra, rb = Vector(Q(M(722, 468), 0.02, RIGHT)), Vector(Q(M(590, 612), 0.02, RIGHT))
rd = (rb - ra).normalized()
rl = (rb - ra).length
k.lathe('reservoir', ra, rd, [(0, 0.008), (0.002, 0.0105), (0.01, 0.0105), (0.012, 0.016), (0.024, 0.0175), (rl * 0.68, 0.0175), (rl * 0.7, 0.0195), (rl * 0.96, 0.0195), (rl, 0.016)], bronze)
k.lathe('res_label', ra + rd * 0.026, rd, [(0, 0.0179), (rl * 0.66 - 0.026, 0.0179)], ink)
k.lathe('res_flash', ra + rd * 0.03, rd, [(0, 0.0182), (0.012, 0.0182)], yellow)
k.sweep('res_bridge', [(al(0.03), 0.02, 0.018), (al(-0.02).lerp(ra, 0.5), 0.018, 0.016), (ra + rd * 0.018, 0.02, 0.02)], black, up=(0, 1, 0))
for s in BOTH:
    k.obox('shock_ear', bot + Vector((0, s * 0.022, 0)), (sd, (0, 1, 0), sd.cross(Vector((0, 1, 0)))), (0.034, 0.009, 0.026), frame_mat, bevel=0.004)
k.bolt((bot.x, bot.z), -0.027, RIGHT, 0.0058)
k.bolt((bot.x, bot.z), 0.027, LEFT, 0.0058)

# ---------- drive ----------
cy = -0.054
c0_, r0, c1_, r1 = Vector(XZ(*E(1425, 385), 0.054)), 0.026, Vector(RC), 0.084
k.disc('sprocket', *RC, cy, r1, 0.044, silver, teeth=47, arms=6, thick=0.0045, sweep_angle=0.0)
k.cyl('front_sprocket', (c0_.x, cy - 0.003, c0_.y), (c0_.x, cy + 0.003, c0_.y), r0 - 0.003, steel)
d = c1_ - c0_
base, off_ = math.atan2(d.y, d.x), math.acos((r0 - r1) / d.length)
path = [c0_ + Vector((math.cos(a_), math.sin(a_))) * r0 for a_ in [base + off_ + (math.tau - 2 * off_) * i / 12 for i in range(13)]]
path += [c1_ + Vector((math.cos(a_), math.sin(a_))) * r1 for a_ in [base - off_ + 2 * off_ * i / 40 for i in range(41)]]
path.append(path[0])
lengths = [(path[i + 1] - path[i]).length for i in range(len(path) - 1)]
total = sum(lengths)
links = int(total / 0.0115 / 2) * 2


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
    end = lambda c, a0: [c + Vector((math.cos(ang + a0 + math.pi * j / 6), math.sin(ang + a0 + math.pi * j / 6))) * 0.0047 for j in range(1, 6)]
    outline = end(p, math.pi / 2) + [p.lerp(q, 0.5) - n * 0.0032] + end(q, -math.pi / 2) + [p.lerp(q, 0.5) + n * 0.0032]
    w = 0.0056 if i % 2 else 0.0038
    for yy in (cy - w, cy + w):
        k.plate('link', [tuple(v) for v in outline], yy, 0.0013, chain_mat, bevel=0.0003)
    k.cyl('pin', (p.x, cy - 0.007, p.y), (p.x, cy + 0.007, p.y), 0.0019, steel, sides=10, bevel=0)
    k.cyl('roller', (p.x, cy - 0.0032, p.y), (p.x, cy + 0.0032, p.y), 0.0034, steel, sides=12, bevel=0)
side('chain_guard', crop(E, ((326, 386), (380, 372), (566, 345), (1000, 292), (1076, 334), (1062, 348), (1000, 386), (662, 393), (650, 430), (650, 470), (668, 505), (620, 531), (556, 470), (490, 426), (380, 402))), 0.094, 0.007, plastic, bevel=0.0025, sides=[RIGHT], r=3)
side('guard_top', crop(E, ((330, 384), (566, 343), (1000, 290), (1010, 300), (566, 356), (380, 380))), 0.078, 0.036, plastic, bevel=0.002, sides=[RIGHT])
side('lower_guard', crop(E, ((646, 632), (700, 620), (712, 646), (856, 568), (861, 626), (762, 740), (690, 790), (650, 793), (584, 796), (570, 784), (600, 720), (652, 690))), 0.07, 0.03, plastic,
     holes=[crop(E, ((698, 738), (736, 682), (756, 672), (722, 734))), crop(E, ((738, 728), (806, 640), (814, 646), (760, 724)))], bevel=0.004, sides=[RIGHT], r=2)
bolts([E(997, 347), E(628, 500)], 0.0975, 0.0055, [RIGHT])
bolts([E(670, 655), E(812, 612)], 0.085, 0.0055, [RIGHT])

# ---------- pictures ----------
k.studio(int(os.environ.get('SAMPLES', 32)))
cam_z = (GROUND - CY) * K
cam_x = (CX - 2988) * K
CAMS = {
    'hero': dict(position=(1.95, -2.15, 0.95), target=(0.02, 0, 0.43), lens=68),
    'left': dict(position=(1.95, 2.15, 0.95), target=(0.02, 0, 0.43), lens=68),
    'rear': dict(position=(-1.9, 2.1, 0.9), target=(0.0, 0, 0.43), lens=68),
    'bars': dict(position=(0.95, -0.62, 1.15), target=(0.24, 0.0, 0.8), lens=58),
    'body': dict(position=(0.55, -1.35, 0.75), target=(0.1, 0, 0.52), lens=66),
    'match': dict(position=(cam_x, -4.0, cam_z), target=(cam_x, 0, cam_z), lens=36 * 4.0 / (6004 * K), res=(1501, 1002), shift=((3002 - CX) / 6004, (CY - 2003.5) / 6004))  # the photo's framing,
}
for v in VIEWS:
    k.shoot(f'{OUT}/hyper_{v}.png', scale=int(os.environ.get('SCALE', 100)), **CAMS[v])
