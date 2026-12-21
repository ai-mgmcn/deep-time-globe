"""Turn present-day polygons on the sphere into render-ready triangle meshes.

Everything here works on unit vectors in three.js axes. A polygon is projected
with a local stereographic projection so that it can be triangulated with
earcut, then the triangles are subdivided on the sphere so that the mesh hugs
the globe.
"""

from __future__ import annotations

from dataclasses import dataclass

import mapbox_earcut as earcut
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union

DEG = np.pi / 180.0


def ecef_to_three(v: np.ndarray) -> np.ndarray:
    """ECEF (x to lon 0, y to lon 90E, z north) -> three.js (x to lon 90E, y north, z to lon 0)."""
    return np.asarray(v, dtype=np.float64)[..., [1, 2, 0]]


def normalize(v: np.ndarray) -> np.ndarray:
    v = np.asarray(v, dtype=np.float64)
    norm = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.where(norm == 0, 1.0, norm)


def angle_between(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    dot = np.clip(np.sum(a * b, axis=-1), -1.0, 1.0)
    return np.arccos(dot)


def densify_ring(ring: np.ndarray, max_step_rad: float) -> np.ndarray:
    """Insert great-circle points so that no edge of the closed ring is longer than max_step_rad."""
    out: list[np.ndarray] = []
    count = len(ring)
    for i in range(count):
        a, b = ring[i], ring[(i + 1) % count]
        theta = float(angle_between(a, b))
        pieces = max(1, int(np.ceil(theta / max_step_rad)))
        out.append(a[None, :])
        if pieces > 1 and theta > 1e-12:
            t = np.arange(1, pieces) / pieces
            sin_theta = np.sin(theta)
            pts = (np.sin((1 - t) * theta)[:, None] * a + np.sin(t * theta)[:, None] * b) / sin_theta
            out.append(pts)
    return np.vstack(out)


@dataclass
class Projection:
    center: np.ndarray
    e1: np.ndarray
    e2: np.ndarray

    @classmethod
    def around(cls, points: np.ndarray) -> "Projection":
        center = normalize(points.sum(axis=0))
        if not np.isfinite(center).all() or np.linalg.norm(points.sum(axis=0)) < 1e-9:
            center = points[0]
        helper = np.array([0.0, 1.0, 0.0]) if abs(center[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
        e1 = normalize(np.cross(helper, center))
        e2 = np.cross(center, e1)
        return cls(center=center, e1=e1, e2=e2)

    def forward(self, points: np.ndarray) -> np.ndarray:
        denom = 1.0 + points @ self.center
        return np.stack([(points @ self.e1) / denom, (points @ self.e2) / denom], axis=1)

    def inverse(self, flat: np.ndarray) -> np.ndarray:
        """Map plane coordinates back onto the sphere (exact inverse of forward)."""
        flat = np.asarray(flat, dtype=np.float64)
        r = np.hypot(flat[:, 0], flat[:, 1])
        theta = 2.0 * np.arctan(r)
        safe = np.where(r > 0, r, 1.0)
        direction = (flat[:, :1] * self.e1 + flat[:, 1:2] * self.e2) / safe[:, None]
        return normalize(self.center * np.cos(theta)[:, None] + direction * np.sin(theta)[:, None])

    def max_angle(self, points: np.ndarray) -> float:
        return float(angle_between(points, self.center).max())


# Polygons of one plate are merged only if they fit comfortably on one side of the globe.
MAX_UNION_ANGLE = 100.0 * DEG


@dataclass
class Piece:
    """One merged polygon: an outer ring and any holes (lakes, inland seas)."""

    exterior: np.ndarray
    holes: list[np.ndarray]


def _polygons_of(geometry) -> list[Polygon]:
    if geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    return [p for g in getattr(geometry, "geoms", []) for p in _polygons_of(g)]


def polygon_pieces(rings: list[np.ndarray], tolerance: float) -> list[Piece]:
    """Merge overlapping rings of the same plate and simplify the result.

    The work is done in a local stereographic projection; results are mapped back to the sphere.
    """
    points = np.vstack(rings)
    proj = Projection.around(points)
    if len(rings) > 1 and proj.max_angle(points) > MAX_UNION_ANGLE:
        return [piece for ring in rings for piece in polygon_pieces([ring], tolerance)]
    polygons: list[Polygon] = []
    for ring in rings:
        polygon = Polygon(proj.forward(ring))
        if not polygon.is_valid:
            polygon = polygon.buffer(0)
        polygons.extend(_polygons_of(polygon))
    if not polygons:
        return []
    merged = unary_union(polygons) if len(polygons) > 1 else polygons[0]
    merged = merged.simplify(tolerance, preserve_topology=True)
    pieces: list[Piece] = []
    for polygon in _polygons_of(merged):
        exterior = proj.inverse(np.asarray(polygon.exterior.coords)[:-1])
        holes = [proj.inverse(np.asarray(h.coords)[:-1]) for h in polygon.interiors]
        pieces.append(Piece(exterior, [h for h in holes if len(h) >= 3]))
    return [p for p in pieces if len(p.exterior) >= 3]


def ring_area_sr(ring: np.ndarray) -> float:
    """Solid angle (steradians) of a ring, as a fan of spherical triangles around its centre.

    Uses the Van Oosterom-Strakhov formula. Valid for rings that fit inside a hemisphere.
    """
    center = Projection.around(ring).center
    b = ring
    c = np.roll(ring, -1, axis=0)
    a = np.broadcast_to(center, b.shape)
    numerator = np.einsum("ij,ij->i", a, np.cross(b, c))
    denominator = 1.0 + np.sum(a * b, axis=1) + np.sum(b * c, axis=1) + np.sum(c * a, axis=1)
    return float(abs(np.sum(2.0 * np.arctan2(numerator, denominator))))


def piece_area_sr(piece: Piece) -> float:
    return ring_area_sr(piece.exterior) - sum(ring_area_sr(h) for h in piece.holes)


def triangulate_rings(rings: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Earcut an outer ring plus holes (all unit vectors). Returns (vertices, triangles), outward winding."""
    vertices = np.vstack(rings)
    proj = Projection.around(rings[0])
    flat = np.ascontiguousarray(proj.forward(vertices), dtype=np.float64)
    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    tri = np.asarray(earcut.triangulate_float64(flat, ends), dtype=np.int64).reshape(-1, 3)
    if len(tri) == 0:
        return vertices, tri
    a, b, c = vertices[tri[:, 0]], vertices[tri[:, 1]], vertices[tri[:, 2]]
    facing = np.einsum("ij,ij->i", np.cross(b - a, c - a), a + b + c)
    flip = facing < 0
    tri[flip] = tri[flip][:, [0, 2, 1]]
    return vertices, tri


def subdivide(vertices: np.ndarray, triangles: np.ndarray, max_edge_rad: float) -> tuple[np.ndarray, np.ndarray]:
    """Split every edge longer than max_edge_rad at its spherical midpoint until none is left.

    Edges are split globally (one midpoint per edge), so the result has no T-junctions.
    """
    verts = [v for v in vertices]
    tris = [tuple(int(i) for i in t) for t in triangles]
    while True:
        midpoints: dict[tuple[int, int], int] = {}
        arr = np.asarray(verts)

        def mid(i: int, j: int) -> int | None:
            key = (i, j) if i < j else (j, i)
            if key in midpoints:
                return midpoints[key]
            if float(angle_between(arr[i], arr[j])) <= max_edge_rad:
                return None
            m = normalize(arr[i] + arr[j])
            verts.append(m)
            midpoints[key] = len(verts) - 1
            return midpoints[key]

        out: list[tuple[int, int, int]] = []
        changed = False
        for a, b, c in tris:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            n = (ab is not None) + (bc is not None) + (ca is not None)
            if n == 0:
                out.append((a, b, c))
                continue
            changed = True
            out += _split_triangle(a, b, c, ab, bc, ca)
        tris = out
        if not changed:
            break
    return np.asarray(verts), np.asarray(tris, dtype=np.int64).reshape(-1, 3)


def _split_triangle(a, b, c, ab, bc, ca):
    """Split triangle (a, b, c) at the given edge midpoints (None = edge not split).

    Winding is preserved. The triangle is rotated until the pattern is one of
    "ab split", "ab and bc split" or "all split".
    """
    n = (ab is not None) + (bc is not None) + (ca is not None)
    if n == 3:
        return [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
    if n == 1:
        while ab is None:
            a, b, c, ab, bc, ca = b, c, a, bc, ca, ab
        return [(a, ab, c), (ab, b, c)]
    # n == 2: rotate so that the unsplit edge is ca
    while ca is not None:
        a, b, c, ab, bc, ca = b, c, a, bc, ca, ab
    return [(ab, b, bc), (a, ab, bc), (a, bc, c)]


@dataclass
class Mesh:
    positions: np.ndarray  # (N, 3) float64 unit vectors, three.js axes
    plate: np.ndarray  # (N,) uint16 plate index
    validity: np.ndarray  # (N, 2) uint16 (begin age, end age) in Ma
    indices: np.ndarray  # (M,) uint32


@dataclass
class Lines:
    positions: np.ndarray
    plate: np.ndarray
    validity: np.ndarray
    indices: np.ndarray  # (K,) uint32, pairs of vertices


@dataclass
class SourcePolygon:
    plate_id: int
    ring: np.ndarray  # (n, 3) unit vectors, three.js axes
    begin: float  # older bound in Ma (may be inf)
    end: float  # younger bound in Ma (may be -inf)


def clamp_age(value: float, ceiling: int) -> int:
    if not np.isfinite(value):
        return 0 if value < 0 else ceiling
    return int(min(max(round(value), 0), ceiling))


def build_meshes(
    polygons: list[SourcePolygon],
    plate_index: dict[int, int],
    *,
    max_age: int,
    simplify_tolerance: float = 0.0008,
    ring_step_deg: float = 1.0,
    triangle_edge_deg: float = 3.0,
    min_area_sr: float = 2e-7,
) -> tuple[Mesh, Lines, dict]:
    land_pos: list[np.ndarray] = []
    land_plate: list[np.ndarray] = []
    land_valid: list[np.ndarray] = []
    land_idx: list[np.ndarray] = []
    line_pos: list[np.ndarray] = []
    line_plate: list[np.ndarray] = []
    line_valid: list[np.ndarray] = []
    line_idx: list[np.ndarray] = []
    land_base = 0
    line_base = 0
    stats = {"polygons": len(polygons), "pieces": 0, "kept": 0, "skipped_small": 0, "skipped_degenerate": 0}

    # Polygons of one plate that exist over the same ages are merged, so overlaps and seams disappear.
    groups: dict[tuple[int, int, int], list[np.ndarray]] = {}
    for poly in polygons:
        ring = normalize(poly.ring)
        if len(ring) < 3:
            stats["skipped_degenerate"] += 1
            continue
        key = (poly.plate_id, clamp_age(poly.begin, max_age), clamp_age(poly.end, max_age))
        groups.setdefault(key, []).append(ring)

    for (plate_id, begin, end), rings in groups.items():
        plate = plate_index[plate_id]
        valid = np.array([begin, end], dtype=np.uint16)
        for piece in polygon_pieces(rings, simplify_tolerance):
            stats["pieces"] += 1
            if piece_area_sr(piece) < min_area_sr:
                stats["skipped_small"] += 1
                continue
            loops = [densify_ring(r, ring_step_deg * DEG) for r in [piece.exterior, *piece.holes]]
            verts, tris = triangulate_rings(loops)
            if len(tris) == 0:
                stats["skipped_degenerate"] += 1
                continue
            verts, tris = subdivide(verts, tris, triangle_edge_deg * DEG)

            land_pos.append(verts)
            land_plate.append(np.full(len(verts), plate, dtype=np.uint16))
            land_valid.append(np.tile(valid, (len(verts), 1)))
            land_idx.append((tris.reshape(-1) + land_base).astype(np.uint32))
            land_base += len(verts)

            for loop in loops:
                count = len(loop)
                line_pos.append(loop)
                line_plate.append(np.full(count, plate, dtype=np.uint16))
                line_valid.append(np.tile(valid, (count, 1)))
                order = np.arange(count)
                pairs = np.stack([order, (order + 1) % count], axis=1).reshape(-1)
                line_idx.append((pairs + line_base).astype(np.uint32))
                line_base += count
            stats["kept"] += 1

    def cat(parts, dtype, shape_tail=()):
        if not parts:
            return np.zeros((0, *shape_tail), dtype=dtype)
        return np.concatenate(parts).astype(dtype)

    mesh = Mesh(
        positions=cat(land_pos, np.float64, (3,)),
        plate=cat(land_plate, np.uint16),
        validity=cat(land_valid, np.uint16, (2,)),
        indices=cat(land_idx, np.uint32),
    )
    lines = Lines(
        positions=cat(line_pos, np.float64, (3,)),
        plate=cat(line_plate, np.uint16),
        validity=cat(line_valid, np.uint16, (2,)),
        indices=cat(line_idx, np.uint32),
    )
    return mesh, lines, stats
