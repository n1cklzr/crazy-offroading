"""Handlebar, grips, brake controls and hoses, shared by the smaller bikes."""
import math
import bikelib as k
from mathutils import Vector


def build(bar, *, bar_mat, grip_mat, perch_mat, lever_mat, plastic, steel, dark, red, bar_radius=0.0111, grip_length=0.115, grip_start=None):
    """`bar` is the left half of the centreline, from the middle out. Returns each side's hose outlet."""
    up_end = Vector(bar[-1])
    g_at = grip_start or up_end.y - grip_length - 0.003

    def on(y):
        s = 1 if y >= 0 else -1
        for a, b in zip(bar, bar[1:]):
            if abs(y) <= b[1] or b is bar[-1]:
                a, b = Vector(a), Vector(b)
                p, d = a.lerp(b, (abs(y) - a.y) / (b.y - a.y)), (b - a).normalized()
                return Vector((p.x, p.y * s, p.z)), Vector((d.x, d.y * s, d.z))

    k.tube('bar', k.rounded([(x, -y, z) for x, y, z in bar[:0:-1]] + list(bar[1:]), 0.035), bar_radius, bar_mat, res=10)
    outlets = {}
    for s in (1, -1):
        g0, d = on(s * g_at)
        n = grip_length
        prof = [(0, 0.016), (0.0005, 0.026), (0.004, 0.0275), (0.007, 0.026), (0.012, 0.0185), (0.02, 0.0152), (n - 0.014, 0.0148), (n - 0.0135, 0.0185), (n - 0.0015, 0.0185), (n, 0.017), (n + 0.0002, 0.0135), (n - 0.001, 0.013)]
        k.lathe('grip', g0, d, prof, grip_mat, sides=48)
        q = d.to_track_quat('Z', 'Y').to_matrix()
        for j in range(20):  # toothed collar on the end
            nrm = q @ Vector((math.cos(j / 20 * math.tau), math.sin(j / 20 * math.tau), 0))
            k.obox('collar_tooth', g0 + d * (n - 0.0075) + nrm * 0.0187, (d, nrm.cross(d), nrm), (0.011, 0.0032, 0.0028), grip_mat, bevel=0.0006)
        for i in range(4):  # raised hexagons around the barrel
            for j in range(6):
                a0 = (j + (i % 2) / 2) / 6 * math.tau
                ring = []
                for h in range(7):
                    t, w = math.cos(h / 6 * math.tau) * 0.008, math.sin(h / 6 * math.tau) * 0.0062
                    nrm = q @ Vector((math.cos(a0 + w / 0.0152), math.sin(a0 + w / 0.0152), 0))
                    ring.append(tuple(g0 + d * (0.034 + i * 0.0185 + t) + nrm * 0.0151))
                k.tube('hex', ring, 0.0007, grip_mat, res=2)
        c0, d1 = on(s * (g_at - 0.05))
        f1 = (Vector((1, 0, 0)) - d1 * d1.x).normalized()
        f1 = (f1 - Vector((0, 0, 0.3))).normalized()
        u1 = d1.cross(f1) * s
        u1 = u1 if u1.z > 0 else -u1
        ax = (d1, f1, u1)
        h, _ = on(s * (g_at - 0.015))
        k.lathe('housing', h - d1 * 0.011, d1, [(0, 0.017), (0.001, 0.02), (0.02, 0.0225), (0.023, 0.0225), (0.024, 0.018)], plastic)
        k.obox('housing_block', h - u1 * 0.018 - f1 * 0.004 - d1 * 0.001, ax, (0.023, 0.032, 0.03), plastic, bevel=0.006)
        if s > 0:
            k.lathe('button', h - u1 * 0.022 - f1 * 0.018, -f1, [(0, 0.005), (0.006, 0.005), (0.007, 0.004)], red)
        for e in (-0.007, 0.007):
            k.lathe('screw', h + u1 * 0.017 + f1 * e * 1.6 - d1 * 0.011, -d1, [(0, 0.0026), (0.0015, 0.0026), (0.0016, 0.0012)], steel, sides=12)
        k.lathe('perch', c0 - d1 * 0.009, d1, [(0, 0.0165), (0.001, 0.0175), (0.017, 0.0175), (0.018, 0.0165)], perch_mat)
        k.obox('perch_arm', c0 + f1 * 0.022, ax, (0.018, 0.026, 0.016), perch_mat, bevel=0.004)
        for dz in (-0.0085, 0.0085):
            k.lathe('perch_bolt', c0 - f1 * 0.0165 + u1 * dz, -f1, [(0, 0.003), (0.004, 0.003)], steel, sides=16)
        body = c0 + f1 * 0.035
        k.lathe('cylinder', body - d1 * 0.044, d1, [(0, 0.006), (0.002, 0.0085), (0.054, 0.0095), (0.06, 0.0105), (0.068, 0.0105), (0.07, 0.007)], perch_mat)
        k.obox('reservoir', body + u1 * 0.012 - d1 * 0.012, ax, (0.046, 0.023, 0.02), perch_mat, bevel=0.004)
        k.obox('lid', body + u1 * 0.0232 - d1 * 0.012, ax, (0.048, 0.025, 0.004), perch_mat, bevel=0.0015)
        k.lathe('sight', body + u1 * 0.012 - d1 * 0.012 + f1 * 0.0112, f1, [(0, 0.0062), (0.001, 0.0062), (0.0012, 0.005), (0.0006, 0.0045)], dark, sides=24)
        for e in (-0.018, 0.018):
            k.lathe('lid_screw', body + u1 * 0.025 + d1 * (e - 0.012), u1, [(0, 0.0026), (0.0013, 0.0024), (0.0014, 0.0012), (0.0006, 0.0011)], steel, sides=14)
        piv = body + d1 * 0.025 + f1 * 0.006
        k.obox('knuckle', piv, ax, (0.022, 0.018, 0.011), lever_mat, bevel=0.0035)
        k.lathe('pivot', piv - u1 * 0.0085, u1, [(0, 0.005), (0.017, 0.005), (0.018, 0.004)], steel)
        k.lathe('reach', piv + f1 * 0.007 - d1 * 0.004, f1, [(0, 0.0042), (0.006, 0.0042), (0.007, 0.0032)], perch_mat, sides=12)
        st = [(0.004, 0.003, 0.012, 0.010), (0.022, 0.009, 0.0125, 0.009), (0.045, 0.01, 0.0115, 0.0085), (0.07, 0.005, 0.011, 0.0085), (0.09, 0.003, 0.010, 0.0085), (0.104, 0.007, 0.009, 0.0085)]
        k.sweep('lever', [(piv + d1 * a + f1 * b, w, hh) for a, b, w, hh in st], lever_mat, up=u1)
        k.lathe('lever_ball', piv + d1 * 0.1 + f1 * 0.0062, d1, [(0, 0.003), (0.002, 0.006), (0.0055, 0.0072), (0.009, 0.006), (0.011, 0.003)], lever_mat, sides=24)
        b0 = body - d1 * 0.044
        k.lathe('banjo', b0, -d1, [(0, 0.006), (0.007, 0.006), (0.008, 0.004), (0.018, 0.004)], steel, sides=20)
        outlets[s] = (b0 - d1 * 0.016, -d1, f1)
        w0, w1 = h - u1 * 0.028, on(s * 0.06)[0]
        k.tube('loom', [tuple(w0), tuple(w0 - d1 * 0.03 - u1 * 0.002), tuple(w1 + Vector((-0.012, 0, -0.012))), (w1.x - 0.01, s * 0.03, w1.z - 0.06)], 0.0026, dark, smooth=True)
    return on, outlets
