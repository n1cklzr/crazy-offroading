"""Building a bike from points measured on a photo. Shared by the models traced from side-on studio shots.

A Trace knows how to turn a photo pixel into metres; everything it builds is given in pixels plus a
distance from the bike's centre plane.
"""
import math
import bikelib as k  # loads bpy, which provides mathutils
import numpy as np
from mathutils import Vector
from shapely.geometry import Polygon

LEFT, RIGHT = 1, -1
BOTH = (LEFT, RIGHT)


def smooth(pts, r):
    """Rounds the corners of an outline."""
    return list(Polygon(pts).buffer(-r).buffer(2 * r).buffer(-r).exterior.coords)[:-1]


class Trace:
    def __init__(self, xz, scale):
        """xz(px, py, d) gives metres for a point d nearer the camera; scale is metres per pixel."""
        self.XZ, self.K = xz, scale

    def Q(self, p, y=0.0, s=1):
        """Pixel to a 3D point y metres out from the middle, on the left (s=1) or right (s=-1)."""
        x, z = self.XZ(*p, abs(y))
        return (x, y * s, z)

    def panel(self, verts, faces):
        return Panel(self, verts, faces)

    def side(self, name, pts, y, thick, material, holes=(), bevel=0.004, sides=BOTH, r=0):
        pts = smooth(pts, r) if r else pts
        d = y + thick / 2
        for s in sides:
            k.plate(name, [self.XZ(*p, d) for p in pts], s * y, thick, material, holes=[[self.XZ(*p, d) for p in (smooth(h, r) if r else h)] for h in holes], bevel=bevel)

    def bolts(self, points, y, r=0.006, sides=BOTH):
        for p in points:
            for s in sides:
                k.bolt(self.XZ(*p, y), s * y, s, r)

    def mark(self, polys, at, scale, angle, s, y, material):
        """Lettering centred on a pixel. scale is in pixels, the angle in degrees as read from side s."""
        a = math.radians(angle)
        right = Vector((-s, 0, 0))
        u = right * math.cos(a) + Vector((0, 0, math.sin(a)))
        v = -right * math.sin(a) + Vector((0, 0, math.cos(a)))
        k.stamp(polys, self.Q(at, y, s), u, v, scale * self.K, material)

    def fender(self, name, stations, material, section, thick=0.003, subsurf=1):
        rows = []
        for a, b, half in stations:
            a, b = Vector(self.Q(a, 0)), Vector(self.Q(b, half))
            b.y = 0
            rows.append([(a + (b - a) * d) + Vector((0, u * half, 0)) for u, d in section])
        ob = k.shell(name, rows, material, thick=thick, subsurf=subsurf)
        if not subsurf:
            ob.data.set_sharp_from_angle(angle=math.radians(16))
            b = ob.modifiers.new('bevel', 'BEVEL')
            b.width, b.segments, b.limit_method, b.angle_limit = 0.002, 3, 'ANGLE', math.radians(16)
        return ob


class Panel:
    """Bodywork as flat facets. Vertices are (px, py, y); artwork is wrapped over the same facets."""

    def __init__(self, space, verts, faces):
        self.t = space
        self.v = verts
        self.tris = [(f[0], f[i], f[i + 1]) for f in faces for i in range(1, len(f) - 1)]

    def build(self, name, material, thick=0.004, bevel=0.0025):
        keys = list(self.v)
        for s in BOTH:
            pts = [self.t.Q(self.v[n][:2], self.v[n][2], s) for n in keys]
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
            if np.hypot(*plane[:2]) > 1.6 * self.t.K:  # nearly edge-on in the photo, so artwork would smear
                continue
            piece = shape.intersection(Polygon([self.v[n][:2] for n in t]).buffer(0.6))
            for g in getattr(piece, 'geoms', [piece]):
                if g.geom_type != 'Polygon' or g.area < 3:
                    continue
                for s in sides:
                    f = lambda ring: [self.t.Q(p[:2], float(plane @ (p[0], p[1], 1)) + lift, s) for p in list(ring.coords)[:-1]]
                    outer = f(g.exterior)
                    if not g.interiors:
                        n_ = sum(((Vector(a) - Vector(outer[0])).cross(Vector(b) - Vector(outer[0])) for a, b in zip(outer[1:], outer[2:])), Vector())
                        order = range(len(outer)) if n_.y * s > 0 else range(len(outer) - 1, -1, -1)
                        k.mesh('graphic', outer, [tuple(order)], material, smooth=False)
                    else:
                        o = Vector(outer[0])
                        ya = plane[:2] / self.t.K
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


def chain(c0, r0, c1, r1, cy, material, steel, pitch=0.0115):
    """A roller chain around two sprockets, given as (x, z) centres and radii, in the plane at cy."""
    c0, c1, f = Vector(c0), Vector(c1), pitch / 0.0115
    d = c1 - c0
    base, off_ = math.atan2(d.y, d.x), math.acos((r0 - r1) / d.length)
    path = [c0 + Vector((math.cos(a), math.sin(a))) * r0 for a in [base + off_ + (math.tau - 2 * off_) * i / 12 for i in range(13)]]
    path += [c1 + Vector((math.cos(a), math.sin(a))) * r1 for a in [base - off_ + 2 * off_ * i / 40 for i in range(41)]]
    path.append(path[0])
    lengths = [(path[i + 1] - path[i]).length for i in range(len(path) - 1)]
    total = sum(lengths)
    links = int(total / pitch / 2) * 2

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
        end = lambda c, a0: [c + Vector((math.cos(ang + a0 + math.pi * j / 6), math.sin(ang + a0 + math.pi * j / 6))) * 0.0047 * f for j in range(1, 6)]
        outline = end(p, math.pi / 2) + [p.lerp(q, 0.5) - n * 0.0032 * f] + end(q, -math.pi / 2) + [p.lerp(q, 0.5) + n * 0.0032 * f]
        w = (0.0056 if i % 2 else 0.0038) * f
        for yy in (cy - w, cy + w):
            k.plate('link', [tuple(v) for v in outline], yy, 0.0013 * f, material, bevel=0.0003)
        k.cyl('pin', (p.x, cy - 0.007 * f, p.y), (p.x, cy + 0.007 * f, p.y), 0.0019 * f, steel, sides=10, bevel=0)
        k.cyl('roller', (p.x, cy - 0.0032 * f, p.y), (p.x, cy + 0.0032 * f, p.y), 0.0034 * f, steel, sides=12, bevel=0)
