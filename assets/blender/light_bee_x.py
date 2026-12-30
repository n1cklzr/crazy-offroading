"""Sur-Ron Light Bee X, traced from a right-hand side photo.

Usage: python light_bee_x.py <stage 1-3> <out dir> [views...]   (COLOR=green for Sage Green)
Points are written in that photo's pixels; P(px, py) converts them to metres.
"""
import math
import os
import sys
import bikelib as k  # loads bpy, which provides mathutils
from mathutils import Vector

STAGE = int(sys.argv[1]) if len(sys.argv) > 1 else 3
OUT = sys.argv[2] if len(sys.argv) > 2 else '.'
VIEWS = sys.argv[3:] or ['hero']

k.reset()
rubber = k.mat('rubber', (26, 25, 25), 0.82)
black = k.mat('black_alu', (22, 22, 24), 0.36, 0.8)
GREEN = os.environ.get('COLOR') == 'green'
paint = k.mat('frame', (112, 122, 58) if GREEN else (16, 16, 18), 0.34, 0.6, coat=0.4)
plastic = k.mat('plastic', (17, 17, 18), 0.42)
matte = k.mat('matte', (30, 30, 32), 0.6)
gold = k.mat('gold', (170, 130, 74), 0.24, 1.0)
steel = k.mat('steel', (170, 172, 176), 0.25, 1.0)
silver = k.mat('silver', (196, 198, 202), 0.3, 1.0)
chrome = k.mat('chrome', (225, 228, 232), 0.08, 1.0)
chain_gold = k.mat('chain', (160, 126, 66), 0.34, 1.0)
yellow = k.mat('yellow', (250, 240, 10), 0.4, coat=0.3)
white = k.mat('white', (232, 234, 236), 0.35, coat=0.4)
red = k.mat('red', (180, 20, 14), 0.3, emit=(255, 30, 10), strength=0.8)
seat_mat = k.mat('seat', (30, 31, 34), 0.75)
spring_mat = k.mat('spring', (205, 207, 205), 0.35, 0.5)
lens_mat = k.mat('lens', (235, 240, 255), 0.04, 0.9, emit=(220, 232, 255), strength=1.4)


# ---------- photo space ----------
S = 1.26 / 782                       # metres per photo pixel (1260 mm wheelbase)
R = 0.311                            # 70/100-19
AZ = R


def XZ(px, py):
    return ((px - 584) * S, AZ + (658 - py) * S)


def P(px, py, y=0.0):
    x, z = XZ(px, py)
    return (x, y, z)


def poly(pts):
    return [XZ(*p) for p in pts]


def side_plate(name, pts, y, thick, material, holes=(), bevel=0.006):
    return k.plate(name, poly(pts), y, thick, material, holes=[poly(h) for h in holes], bevel=bevel)


def pair(name, pts, y, thick, material, **kw):
    for s in (-1, 1):
        side_plate(name, pts, s * y, thick, material, **kw)


def bolts(points, y, r=0.009):
    for p in points:
        for s in (-1, 1):
            k.bolt(XZ(*p), s * y, s, r)


CHAIN = -1  # drive side is the right
REAR = XZ(193, 658)
FX, RX = XZ(975, 658)[0], REAR[0]
low, high = Vector(P(975, 658)), Vector(P(748, 257))
AXIS = (high - low).normalized()
AHEAD = Vector((AXIS.z, 0, -AXIS.x))
RAKE = math.atan2(-AXIS.x, AXIS.z)
FORK = (high - low).length


def fork(t, y=0.0, ahead=0.0):
    p = low + AXIS * t + AHEAD * ahead
    return (p.x, y, p.z)


# ========== 1: wheels, fork, cockpit ==========
for x in (FX, RX):
    k.wheel(x, AZ, radius=R, width=0.078, rim_radius=0.245, tyre_mat=rubber, rim_mat=black,
            spoke_mat=silver, hub_mat=black, hub_width=0.12)
    for s in (-1, 1):
        k.text('CST', (x, s * 0.0405, AZ - R + 0.05), 0.03, red, rot=(math.pi / 2, 0, math.pi if s > 0 else 0))

k.disc('rotor_f', FX, AZ, -CHAIN * 0.072, 0.108, 0.058, silver, slots=9)
k.disc('rotor_r', RX, AZ, -CHAIN * 0.074, 0.095, 0.05, silver, slots=8)


def caliper(cx, cz, y, ang):
    k.box('caliper', (cx, y, cz), (0.05, 0.04, 0.09), black, rot_y=ang, bevel=0.012)
    for dz in (-0.024, 0.024):
        k.bolt((cx + math.sin(ang) * dz, cz + math.cos(ang) * dz), y + math.copysign(0.02, y), math.copysign(1, y), 0.008)


caliper(FX - 0.092, AZ + 0.055, -CHAIN * 0.076, -1.05)
caliper(RX + 0.092, AZ + 0.03, -CHAIN * 0.078, 1.25)

grey = k.mat('grey_alu', (120, 122, 126), 0.35, 0.9)
for s in (-1, 1):
    y = s * 0.094
    k.cyl('dropout', fork(-0.03, y), fork(0.075, y), 0.025, black)
    k.cyl('lower', fork(0.06, y), fork(0.34, y), 0.019, black)
    k.cyl('seal', fork(0.29, y), fork(0.325, y), 0.029, black)
    k.cyl('upper', fork(0.31, y), fork(FORK - 0.025, y), 0.0245, gold)
    k.cyl('cap', fork(FORK - 0.025, y), fork(FORK + 0.01, y), 0.027, silver)
    k.cyl('adjuster', fork(FORK + 0.01, y), fork(FORK + 0.026, y), 0.012, black)
    k.tube('guard', [fork(0.02, s * 0.108, 0.022), fork(0.16, s * 0.112, 0.03), fork(0.31, s * 0.104, 0.024)], 0.019, plastic, smooth=True)
    mid = fork(0.165, s * 0.129, 0.031)
    ang = -(math.pi / 2 + RAKE)
    k.text('SURRON', mid, 0.036, white, rot=(math.pi / 2, ang + math.pi if s > 0 else -ang, math.pi if s > 0 else 0))
    k.box('decal', fork(0.035, s * 0.125, 0.025), (0.018, 0.004, 0.035), yellow, rot_y=-RAKE, bevel=0.002)
    k.bolt((FX, AZ), s * 0.12, s, 0.013)
    k.cyl('collar', fork(FORK - 0.2, y), fork(FORK - 0.155, y), 0.033, grey)
for t in (FORK - 0.19, FORK - 0.035):
    k.box('clamp', fork(t, 0, -0.004), (0.068, 0.24, 0.034), black, rot_y=-RAKE, bevel=0.012)
    for s in (-1, 1):
        k.cyl('clamp_eye', fork(t - 0.017, s * 0.094), fork(t + 0.017, s * 0.094), 0.035, black)
k.cyl('steerer', fork(FORK - 0.22), fork(FORK + 0.005), 0.021, black)
k.tube('hose', [(FX - 0.085, 0.1, AZ + 0.095), fork(0.2, 0.13, -0.045), fork(0.42, 0.13, -0.02),
                P(825, 330, 0.11), P(800, 250, 0.13), P(720, 200, 0.2)], 0.0045, plastic, smooth=True)

# handlebar: rises and sweeps back from the clamp
for s in (-1, 1):
    k.cyl('riser', P(748, 262, s * 0.04), P(736, 240, s * 0.04), 0.018, black)
k.tube('bar', [P(668, 157, -0.39), P(690, 170, -0.27), P(718, 200, -0.13), P(736, 240, -0.045),
               P(736, 240, 0.045), P(718, 200, 0.13), P(690, 170, 0.27), P(668, 157, 0.39)], 0.0112, black)
for s in (-1, 1):
    k.tube('grip', [P(690, 170, s * 0.285), P(668, 157, s * 0.39)], 0.0175, rubber)
    k.cyl('flange', P(691, 171, s * 0.278), P(688, 169, s * 0.288), 0.028, matte)
    k.box('master', P(712, 194, s * 0.21), (0.042, 0.05, 0.036), black, rot_y=-0.6, bevel=0.01)
    k.tube('lever', [P(718, 196, s * 0.215), P(742, 188, s * 0.25), P(722, 172, s * 0.36)], 0.0058, black, smooth=True)
    k.box('switch', P(699, 176, s * 0.255), (0.035, 0.028, 0.045), plastic, rot_y=-0.6, bevel=0.009)
k.box('display', P(742, 228), (0.04, 0.07, 0.045), plastic, rot_y=-0.5, bevel=0.012)

# headlamp pod
k.cyl('lamp_body', P(776, 256), P(822, 254), 0.031, plastic, r2=0.036, bevel=0.006)
k.cyl('lamp_ring', P(820, 254), P(830, 254), 0.038, matte)
k.cyl('lamp_lens', P(829, 254), P(832, 254), 0.027, lens_mat)
for i in range(4):
    k.box('cooling', P(786 + i * 8, 253), (0.004, 0.078, 0.05), matte, bevel=0.0015)

# number plate and the two halves of the front fender
rows = []
for px, py, half in ((766, 266, 0.05), (792, 290, 0.075), (815, 320, 0.072), (836, 347, 0.045)):
    x, z = XZ(px, py)
    rows.append([(x + 0.03 - abs(u) * 0.045, u * half, z) for u in (-1, -0.6, -0.2, 0.2, 0.6, 1)])
k.shell('number_plate', rows, plastic, thick=0.007)
k.shell('plate_flash', [[(x + 0.0045, y * 0.6, z) for x, y, z in r] for r in rows[1:3]], yellow, thick=0.002)


def fender(name, stations):
    rows = []
    for px, py, half in stations:
        x, z = XZ(px, py)
        rows.append([(x, u * half, z - 0.03 * u * u + (0.007 if abs(u) < 0.3 else 0)) for u in (-1, -0.7, -0.35, 0, 0.35, 0.7, 1)])
    k.shell(name, rows, plastic, thick=0.005)


fender('front_fender', ((806, 376, 0.045), (840, 356, 0.07), (885, 344, 0.076), (935, 342, 0.068), (978, 347, 0.044), (1013, 354, 0.006)))
fender('fender_tail', ((826, 372, 0.05), (800, 390, 0.052), (772, 420, 0.042), (744, 452, 0.02)))

if STAGE >= 2:
    # ========== 2: frame, battery, motor, suspension, drive ==========
    k.cyl('head_tube', P(752, 290), P(778, 344), 0.042, paint)
    outer = [(744, 286), (780, 342), (756, 368), (716, 446), (692, 522), (668, 558), (634, 572), (622, 592), (600, 594), (588, 578),
             (556, 586), (532, 602), (526, 626), (546, 652), (556, 672), (522, 678), (503, 664), (486, 638), (466, 604), (464, 574),
             (482, 543), (503, 498), (543, 441), (590, 386), (640, 362), (700, 318)]
    window = [(738, 330), (756, 348), (718, 405), (690, 470), (670, 532), (652, 545), (575, 550), (545, 545), (536, 528),
              (562, 480), (604, 424), (648, 390), (700, 360)]
    slot = [(496, 572), (522, 570), (504, 600), (490, 592)]
    pair('rail', outer, 0.088, 0.028, paint, holes=[window, slot], bevel=0.01)
    for s in (-1, 1):
        k.tube('lip', [P(748, 297, s * 0.101), P(645, 372, s * 0.101), P(592, 396, s * 0.101), P(545, 452, s * 0.101), P(490, 540, s * 0.101)], 0.006, paint)
    bolts([(766, 345), (600, 400), (535, 575), (480, 577), (505, 660), (590, 581), (612, 587)], 0.103, 0.009)
    for p in ((760, 330), (640, 375), (540, 470), (515, 655), (610, 570)):
        k.cyl('crossbar', P(p[0], p[1], -0.085), P(p[0], p[1], 0.085), 0.015, black)

    # battery, its ribs, and the black nose ahead of the downtube
    side_plate('battery', [(736, 335), (752, 352), (686, 540), (660, 556), (548, 556), (530, 530), (560, 478), (604, 420), (650, 386), (702, 356)], 0, 0.152, matte, bevel=0.012)
    for s in (-1, 1):
        for a_, b_ in (((662, 385), (600, 548)), ((688, 375), (628, 548)), ((711, 372), (658, 535))):
            k.tube('rib', [P(*a_, s * 0.077), P(*b_, s * 0.077)], 0.0055, black)
    side_plate('controller', [(718, 420), (726, 442), (694, 566), (662, 596), (646, 588), (668, 556), (692, 520), (712, 448)], 0, 0.112, black, bevel=0.012)
    for i in range(10):
        t = i / 9
        k.box('fin', P(722 - 32 * t, 448 + 112 * t), (0.016, 0.12, 0.005), black, rot_y=0.3, bevel=0.0018)

    # top cover over the battery
    side_plate('tank', [(553, 370), (564, 346), (636, 322), (692, 317), (710, 327), (682, 345), (624, 353), (602, 379), (574, 381)], 0, 0.15, plastic, bevel=0.022)
    side_plate('tank_base', [(574, 381), (602, 352), (692, 326), (648, 376), (600, 398), (578, 398)], 0, 0.128, matte, bevel=0.008)
    for s in (-1, 1):
        k.text('SUR-RON', P(606, 339, s * 0.0775), 0.022, white, rot=(math.pi / 2, s * -0.2, math.pi if s > 0 else 0))
    k.cyl('lock', P(562, 377, -0.085), P(562, 377, 0.085), 0.017, silver)

    # motor and gearbox
    side_plate('gearbox', [(480, 580), (545, 556), (622, 566), (662, 590), (640, 645), (590, 678), (535, 680), (500, 655), (476, 610)], 0, 0.128, black, bevel=0.016)
    cx, cz = XZ(560, 620)
    k.cyl('motor', (cx, -0.082, cz), (cx, 0.082, cz), 0.072, black, bevel=0.008)
    for s in (-1, 1):
        k.cyl('motor_cover', (cx, s * 0.08, cz), (cx, s * 0.106, cz), 0.057, matte, bevel=0.009)
        k.cyl('cover_ring', (cx, s * 0.104, cz), (cx, s * 0.1075, cz), 0.044, yellow if s != CHAIN else black)
        k.cyl('cover_cap', (cx, s * 0.104, cz), (cx, s * 0.11, cz), 0.04, black, bevel=0.003)
        k.text('Sur-ron', (cx - 0.004, s * 0.111, cz - 0.008), 0.022, white, rot=(math.pi / 2, 0, math.pi if s > 0 else 0))
        for i in range(6):
            a_ = i / 6 * math.tau + 0.4
            k.bolt((cx + math.cos(a_) * 0.064, cz + math.sin(a_) * 0.064), s * 0.084, s, 0.005)
    for i in range(16):
        a_ = -1.1 + i * 0.13
        k.box('motor_fin', (cx + math.cos(a_) * 0.077, 0, cz + math.sin(a_) * 0.077), (0.012, 0.13, 0.004), black, rot_y=-a_, bevel=0.001)
    side_plate('skid', [(516, 660), (540, 694), (600, 700), (652, 650), (690, 578), (668, 572), (632, 636), (594, 670), (548, 678)], 0, 0.158, plastic, bevel=0.008)

    # footpegs and side stand
    for s in (-1, 1):
        k.tube('peg_arm', [P(488, 612, s * 0.09), P(470, 632, s * 0.135), P(468, 636, s * 0.16)], 0.013, black)
        k.box('peg', P(468, 636, s * 0.198), (0.05, 0.09, 0.022), silver, bevel=0.006)
        for i in range(5):
            for dx in (-12, 12):
                k.cyl('tooth', P(468 + dx, 632, s * (0.165 + i * 0.017)), P(468 + dx, 624, s * (0.165 + i * 0.017)), 0.0045, silver, r2=0.001, sides=8)
    k.tube('stand', [P(455, 645, CHAIN * 0.11), P(450, 670, CHAIN * 0.15), P(474, 826, CHAIN * 0.21)], 0.012, black)
    k.box('stand_foot', P(478, 832, CHAIN * 0.215), (0.07, 0.04, 0.012), black, bevel=0.004)
    k.coil(P(462, 640, CHAIN * 0.14), P(464, 710, CHAIN * 0.165), 0.009, 0.002, 14, silver)

    # swingarm
    arm = [(180, 648), (240, 620), (330, 566), (386, 532), (410, 534), (440, 554), (476, 564), (494, 578), (478, 596), (422, 586), (380, 592), (252, 656), (214, 674), (180, 672)]
    pair('swingarm', arm, 0.098, 0.03, paint, holes=[[(322, 596), (380, 566), (428, 572), (380, 578), (330, 600)], [(236, 645), (290, 620), (300, 622), (244, 650)]], bevel=0.01)
    k.box('brace', P(402, 560), (0.07, 0.175, 0.05), paint, rot_y=-0.5, bevel=0.015)
    bolts([(482, 577)], 0.116, 0.017)
    for s in (-1, 1):
        k.bolt(REAR, s * 0.116, s, 0.015)
        side_plate('adjuster', [(178, 648), (205, 646), (210, 672), (178, 674)], s * 0.108, 0.012, silver, bevel=0.003)
        k.text('Sur-Ron  LIGHT BEE', P(338, 578, s * 0.115), 0.022, white, rot=(math.pi / 2, s * -0.53, math.pi if s > 0 else 0))

    # shock and linkage
    top, bot = Vector(P(522, 425)), Vector(P(452, 548))
    k.cyl('shock_body', top, top.lerp(bot, 0.55), 0.024, gold)
    k.cyl('shock_head', top, top.lerp(bot, 0.16), 0.03, black)
    k.cyl('shock_shaft', top.lerp(bot, 0.5), bot, 0.01, chrome)
    k.coil(top.lerp(bot, 0.33), top.lerp(bot, 0.93), 0.036, 0.008, 6.5, spring_mat)
    for t in (0.29, 0.93):
        k.cyl('spring_seat', top.lerp(bot, t), top.lerp(bot, t + 0.045), 0.045, black)
    k.cyl('reservoir', P(505, 432, CHAIN * 0.055), P(478, 474, CHAIN * 0.055), 0.021, gold)
    k.cyl('res_cap', P(510, 425, CHAIN * 0.055), P(505, 432, CHAIN * 0.055), 0.017, black)
    k.cyl('top_eye', P(522, 425, -0.085), P(522, 425, 0.085), 0.014, black)
    pair('rocker', [(424, 498), (438, 500), (442, 512), (432, 540), (418, 536), (420, 506)], 0.05, 0.014, black, bevel=0.004)
    pair('link', [(428, 499), (436, 495), (504, 522), (500, 534), (430, 510)], 0.064, 0.012, black, bevel=0.004)
    pair('pull_rod', [(420, 530), (436, 530), (460, 575), (446, 580)], 0.04, 0.012, black, bevel=0.004)
    bolts([(430, 505), (500, 528), (425, 535)], 0.072, 0.008)

    # chain
    c0, r0, c1, r1 = Vector(XZ(487, 594)), 0.033, Vector(REAR), 0.098
    cy = CHAIN * 0.078
    k.disc('sprocket', RX, AZ, cy, r1, 0.046, silver, teeth=48, slots=6, thick=0.006)
    k.disc('front_sprocket', c0.x, c0.y, cy, r0, 0.012, steel, teeth=14, slots=4, thick=0.007)
    d = c1 - c0
    base, off = math.atan2(d.y, d.x), math.acos((r0 - r1) / d.length)
    path = [c0 + Vector((math.cos(a_), math.sin(a_))) * r0 for a_ in [base + off + (math.tau - 2 * off) * i / 12 for i in range(13)]]
    path += [c1 + Vector((math.cos(a_), math.sin(a_))) * r1 for a_ in [base - off + 2 * off * i / 30 for i in range(31)]]
    path.append(path[0])
    lengths = [(path[i + 1] - path[i]).length for i in range(len(path) - 1)]
    total = sum(lengths)
    links = int(total / 0.0135)

    def at(v):
        for i, L in enumerate(lengths):
            if v <= L:
                return path[i].lerp(path[i + 1], v / L if L else 0)
            v -= L
        return path[-1]

    for i in range(links):
        p, q = at(i * total / links), at((i + 1) * total / links)
        for yy in (cy - 0.0048, cy + 0.0048):
            k.tube('link', [(p.x, yy, p.y), (q.x, yy, q.y)], 0.0046 if i % 2 else 0.0038, chain_gold, res=3)
        k.cyl('pin', (p.x, cy - 0.0065, p.y), (p.x, cy + 0.0065, p.y), 0.0034, steel, sides=10, bevel=0)

if STAGE >= 3:
    # ========== 3: seat, tail, guards, graphics ==========
    sub = [(296, 340), (420, 383), (484, 386), (552, 372), (584, 384), (604, 404), (592, 414), (556, 402), (496, 396), (482, 402),
           (486, 420), (544, 464), (536, 482), (514, 482), (456, 434), (420, 396), (330, 362)]
    pair('subframe', sub, 0.066, 0.02, plastic, holes=[[(484, 400), (548, 406), (556, 420), (522, 430), (490, 416)]], bevel=0.007)
    bolts([(590, 399), (526, 471)], 0.079, 0.008)

    def seat_section(px, top, bottom, half):
        x = XZ(px, 0)[0]
        t, b = XZ(0, top)[1], XZ(0, bottom)[1]
        h = t - b
        return [(x, 0, b), (x, half * 0.8, b), (x, half, b + h * 0.45), (x, half * 0.74, t - h * 0.06),
                (x, 0, t), (x, -half * 0.74, t - h * 0.06), (x, -half, b + h * 0.45), (x, -half * 0.8, b)]

    k.loft('seat', [seat_section(*v) for v in (
        (550, 351, 372, 0.03), (538, 341, 376, 0.05), (505, 341, 384, 0.058), (465, 346, 391, 0.072),
        (420, 340, 390, 0.092), (370, 329, 378, 0.094), (325, 325, 359, 0.076), (288, 325, 337, 0.035))], seat_mat)
    k.tube('piping', [P(535, 361, -0.056), P(460, 370, -0.078), P(400, 362, -0.098), P(320, 344, -0.07)], 0.0028, plastic, smooth=True)

    fender('tail', ((352, 354, 0.07), (312, 344, 0.066), (262, 332, 0.042), (208, 326, 0.008)))
    k.box('tail_lamp', P(398, 397), (0.02, 0.06, 0.034), red, rot_y=0.3, bevel=0.007)
    side_plate('plate_holder', [(403, 390), (426, 393), (442, 466), (417, 458)], 0, 0.11, silver, bevel=0.002)

    fender('hugger', ((381, 556, 0.06), (362, 527, 0.062), (340, 500, 0.048), (312, 475, 0.012)))
    for s in (-1, 1):
        side_plate('chain_guard', [(134, 580), (200, 576), (322, 560), (356, 566), (262, 598), (230, 638), (204, 632), (216, 600), (142, 592)], s * 0.09, 0.008, plastic,
                   holes=[[(196, 582), (240, 580), (238, 588), (198, 590)]], bevel=0.002)
    bolts([(200, 628), (222, 636)], 0.098, 0.007)

    # yellow, white and black panels on the spars and battery
    def graphic(pts, material, y):
        for s in (-1, 1):
            side_plate('graphic', pts, s * y, 0.0014, material, bevel=0.0003)

    on_rail, on_batt = 0.1028, 0.0767
    graphic([(700, 325), (716, 336), (680, 366), (660, 360)], black if GREEN else yellow, on_rail)
    graphic([(645, 368), (668, 376), (600, 428), (578, 410)], yellow, on_rail)
    graphic([(586, 406), (606, 420), (556, 488), (541, 470)], yellow, on_rail)
    graphic([(572, 424), (597, 422), (532, 512), (515, 500)], matte, on_rail + 0.0006)
    graphic([(537, 476), (558, 492), (528, 540), (500, 530), (505, 505)], yellow, on_rail)
    graphic([(741, 358), (757, 362), (742, 394), (722, 397)], black, on_rail)
    graphic([(720, 410), (737, 405), (706, 470), (694, 462)], yellow, on_rail)
    graphic([(668, 392), (690, 384), (676, 430), (650, 440)], yellow, on_batt)
    graphic([(604, 446), (646, 430), (632, 478), (586, 494)], yellow, on_batt)
    graphic([(652, 452), (706, 420), (694, 458), (640, 488)], yellow, on_batt)
    graphic([(560, 496), (598, 500), (584, 544), (545, 538)], yellow, on_batt)
    graphic([(610, 488), (630, 490), (620, 540), (596, 544)], yellow, on_batt)
    graphic([(596, 484), (636, 492), (690, 468), (700, 484), (646, 506), (592, 508)], white, on_batt + 0.0007)
    graphic([(660, 506), (686, 492), (668, 540), (648, 542)], yellow, on_batt)
    for s in (-1, 1):
        side_plate('sub_flash', [(502, 388), (548, 394), (560, 404), (516, 398)], s * 0.0772, 0.0014, yellow, bevel=0.0003)

    k.tube('cable', [P(722, 226, -0.18), P(792, 282, -0.11), P(752, 356, -0.07), P(722, 410, -0.075), P(690, 540, -0.07), P(650, 590, -0.08)], 0.006, plastic, smooth=True)
    k.tube('phase', [P(664, 584, 0.05), P(636, 610, 0.072), P(606, 616, 0.085)], 0.009, matte, smooth=True)
    for i in range(3):
        k.cyl('gland', P(622, 596 + i * 17, CHAIN * 0.07), P(622, 596 + i * 17, CHAIN * 0.102), 0.009, silver)

k.studio()
CAMS = {
    'hero': dict(position=(2.35, 2.55, 1.12), target=(0.02, 0, 0.53), lens=68),
    'right': dict(position=(1.9, -2.9, 1.05), target=(0.0, 0, 0.55), lens=70),
    'match': dict(position=(0.026, -6, 0.606), target=(0.026, 0, 0.606), ortho=1200 * S, res=(1200, 949)),
    'detail': dict(position=(0.35, -1.45, 0.85), target=(-0.07, 0, 0.55), lens=62),
}
for v in VIEWS:
    k.shoot(f"{OUT}/lbx_{'green_' if GREEN else ''}s{STAGE}_{v}.png", **CAMS[v])
