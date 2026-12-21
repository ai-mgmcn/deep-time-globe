import numpy as np
import pytest

from drift_pipeline import geometry as g

DEG = np.pi / 180


def vec(lat, lon):
    """Unit vector in three.js axes for a lat/lon in degrees."""
    la, lo = lat * DEG, lon * DEG
    return np.array([np.cos(la) * np.sin(lo), np.sin(la), np.cos(la) * np.cos(lo)])


def ring(lat, lon, half):
    return np.array([vec(lat - half, lon - half), vec(lat - half, lon + half), vec(lat + half, lon + half), vec(lat + half, lon - half)])


def test_ecef_to_three_is_a_proper_rotation():
    # ECEF x (lon 0) -> three z, ECEF y (lon 90E) -> three x, ECEF z (north) -> three y
    assert np.allclose(g.ecef_to_three([1, 0, 0]), [0, 0, 1])
    assert np.allclose(g.ecef_to_three([0, 1, 0]), [1, 0, 0])
    assert np.allclose(g.ecef_to_three([0, 0, 1]), [0, 1, 0])
    m = np.array([g.ecef_to_three(e) for e in np.eye(3)])
    assert np.isclose(np.linalg.det(m), 1.0)


def test_normalize_handles_zero_vector():
    assert np.allclose(g.normalize([0, 0, 0]), [0, 0, 0])
    assert np.allclose(np.linalg.norm(g.normalize([[3, 4, 0], [0, 0, 2]]), axis=1), 1)


def test_angle_between():
    assert np.isclose(g.angle_between(vec(0, 0), vec(0, 90)), np.pi / 2)
    assert np.isclose(g.angle_between(vec(0, 0), vec(0, 0)), 0)


def test_densify_ring_bounds_every_edge():
    r = ring(0, 0, 10)
    dense = g.densify_ring(r, 1.0 * DEG)
    assert len(dense) > len(r)
    gaps = g.angle_between(dense, np.roll(dense, -1, axis=0))
    assert gaps.max() <= 1.0 * DEG + 1e-9
    assert np.allclose(np.linalg.norm(dense, axis=1), 1)


def test_densify_ring_keeps_short_edges_and_zero_length_edges():
    r = np.array([vec(0, 0), vec(0, 0), vec(0.1, 0.1), vec(0.1, 0)])
    dense = g.densify_ring(r, 1.0 * DEG)
    assert len(dense) == 4


def test_projection_basis_is_orthonormal_and_handles_polar_and_degenerate_input():
    for pts in (ring(0, 0, 5), ring(89, 0, 1)):
        p = g.Projection.around(pts)
        assert np.isclose(np.linalg.norm(p.center), 1)
        assert abs(p.e1 @ p.center) < 1e-9 and abs(p.e2 @ p.center) < 1e-9 and abs(p.e1 @ p.e2) < 1e-9
    antipodal = np.array([vec(0, 0), vec(0, 180), vec(10, 90)])
    antipodal = antipodal[:2]  # sums to zero: centre falls back to the first point
    assert np.allclose(g.Projection.around(antipodal).center, antipodal[0])
    flat = g.Projection.around(ring(0, 0, 5)).forward(ring(0, 0, 5))
    assert flat.shape == (4, 2) and np.isfinite(flat).all()


def test_ring_area_matches_the_spherical_excess():
    # a 10x10 degree square at the equator is about (10 deg in rad)^2 steradians
    area = g.ring_area_sr(ring(0, 0, 5))
    assert area == pytest.approx((10 * DEG) ** 2, rel=0.01)
    # the same square near the pole is smaller by cos(lat)
    assert g.ring_area_sr(ring(60, 0, 5)) < area


def tri_area_sum(verts, tris):
    a, b, c = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    return 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1).sum()


def edges_of(tris):
    e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    return np.sort(e, axis=1)


def test_subdivide_bounds_edges_keeps_area_and_leaves_no_cracks():
    verts, tris = g.triangulate_rings([g.densify_ring(ring(0, 0, 20), 5 * DEG)])
    before = tri_area_sum(verts, tris)
    nv, nt = g.subdivide(verts, tris, 3 * DEG)
    e = edges_of(nt)
    lengths = g.angle_between(nv[e[:, 0]], nv[e[:, 1]])
    assert lengths.max() <= 3 * DEG + 1e-9
    assert np.allclose(np.linalg.norm(nv, axis=1), 1)
    # interior edges are shared by exactly two triangles, boundary edges by one; never three or more
    _, counts = np.unique(e, axis=0, return_counts=True)
    assert counts.max() <= 2
    assert tri_area_sum(nv, nt) == pytest.approx(before, rel=0.02)


def test_subdivide_leaves_small_triangles_alone():
    verts = np.array([vec(0, 0), vec(0, 1), vec(1, 0)])
    nv, nt = g.subdivide(verts, np.array([[0, 1, 2]]), 3 * DEG)
    assert len(nv) == 3 and nt.tolist() == [[0, 1, 2]]


@pytest.mark.parametrize("long_edges", [(0,), (1,), (2,), (0, 1), (1, 2), (2, 0), (0, 1, 2)])
def test_split_patterns_preserve_winding_and_cover_the_triangle(long_edges):
    # Build a triangle where only the chosen edges are long, by moving vertices.
    a, b, c = vec(0, 0), vec(0, 8), vec(1.2, 4)
    tri = [a, b, c]
    verts = np.array(tri)
    chosen = set(long_edges)
    mids = {i: g.normalize(verts[i] + verts[(i + 1) % 3]) for i in range(3)}
    nv = list(verts)
    ids = {}
    for i in range(3):
        if i in chosen:
            nv.append(mids[i])
            ids[i] = len(nv) - 1
        else:
            ids[i] = None
    out = g._split_triangle(0, 1, 2, ids[0], ids[1], ids[2])
    arr = np.array(nv)
    tris = np.array(out)
    assert len(out) == {1: 2, 2: 3, 3: 4}[len(long_edges)]
    assert tri_area_sum(arr, tris) == pytest.approx(tri_area_sum(verts, np.array([[0, 1, 2]])), rel=0.01)
    for t in tris:  # same orientation as the original
        p, q, r = arr[t]
        orig = np.cross(verts[1] - verts[0], verts[2] - verts[0]) @ verts.sum(axis=0)
        assert (np.cross(q - p, r - p) @ (p + q + r)) * orig > 0


def test_clamp_age():
    assert g.clamp_age(float("inf"), 1000) == 1000
    assert g.clamp_age(float("-inf"), 1000) == 0
    assert g.clamp_age(1800.0, 1000) == 1000
    assert g.clamp_age(-3.0, 1000) == 0
    assert g.clamp_age(42.4, 1000) == 42


def source(plate, lat, lon, half, begin=1800.0, end=float("-inf")):
    return g.SourcePolygon(plate, ring(lat, lon, half), begin, end)


def test_build_meshes_with_nothing_to_draw():
    mesh, lines, stats = g.build_meshes([], {}, max_age=10)
    assert len(mesh.positions) == 0 and len(lines.indices) == 0 and stats["kept"] == 0


def rect(lat0, lat1, lon0, lon1):
    return np.array([vec(lat0, lon0), vec(lat0, lon1), vec(lat1, lon1), vec(lat1, lon0)])


def test_projection_inverse_undoes_forward():
    pts = np.vstack([ring(30, 40, 20), vec(30, 40)[None, :]])
    proj = g.Projection.around(pts)
    assert np.allclose(proj.inverse(proj.forward(pts)), pts, atol=1e-9)
    assert np.allclose(proj.inverse(np.zeros((1, 2))), [proj.center])  # the centre of the projection
    assert proj.max_angle(pts) == pytest.approx(g.angle_between(pts, proj.center).max())


def test_polygon_pieces_merge_overlapping_rings_into_one_outline():
    a, b = rect(0, 10, 0, 10), rect(5, 15, 5, 15)
    pieces = g.polygon_pieces([a, b], 1e-4)
    assert len(pieces) == 1
    merged = g.piece_area_sr(pieces[0])
    assert max(g.ring_area_sr(a), g.ring_area_sr(b)) < merged < g.ring_area_sr(a) + g.ring_area_sr(b)
    assert np.allclose(np.linalg.norm(pieces[0].exterior, axis=1), 1)


def test_polygon_pieces_keep_holes():
    frame = [rect(1, 6, -6, 6), rect(-6, -1, -6, 6), rect(-6, 6, -6, -1), rect(-6, 6, 1, 6)]
    (piece,) = g.polygon_pieces(frame, 1e-4)
    assert len(piece.holes) == 1
    assert g.piece_area_sr(piece) < g.ring_area_sr(piece.exterior)
    assert g.ring_area_sr(piece.holes[0]) == pytest.approx((2 * DEG) ** 2, rel=0.05)


def test_polygon_pieces_keep_separate_rings_separate():
    pieces = g.polygon_pieces([rect(0, 5, 0, 5), rect(0, 5, 40, 45)], 1e-4)
    assert len(pieces) == 2


def test_polygon_pieces_do_not_merge_a_group_that_spans_the_globe():
    rings = [rect(-5, 5, 0, 10), rect(-5, 5, 120, 130), rect(-5, 5, 240, 250)]
    assert len(g.polygon_pieces(rings, 1e-4)) == 3


def test_polygon_pieces_repair_self_crossing_rings_and_drop_empty_ones():
    bowtie = np.array([vec(0, 0), vec(5, 5), vec(5, 0), vec(0, 5)])
    pieces = g.polygon_pieces([bowtie], 1e-6)
    assert pieces and all(len(p.exterior) >= 3 for p in pieces)
    flat = np.array([vec(0, 0), vec(0, 1), vec(0, 2)])
    assert g.polygon_pieces([flat], 1e-6) == []


def test_piece_area_subtracts_holes():
    outer = rect(-10, 10, -10, 10)
    hole = rect(-2, 2, -2, 2)
    assert g.piece_area_sr(g.Piece(outer, [hole])) == pytest.approx(g.ring_area_sr(outer) - g.ring_area_sr(hole))


def facing_out(verts, tris):
    a, b, c = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
    return (np.einsum("ij,ij->i", np.cross(b - a, c - a), a + b + c) > 0).all()


def test_triangulate_rings_covers_the_polygon_with_outward_triangles():
    verts, tris = g.triangulate_rings([ring(20, 30, 6)])
    assert tris.shape == (2, 3) and facing_out(verts, tris)


def test_triangulate_rings_flips_triangles_when_winding_is_reversed():
    verts, tris = g.triangulate_rings([ring(20, 30, 6)[::-1].copy()])
    assert facing_out(verts, tris)


def test_triangulate_rings_leaves_the_hole_empty():
    outer = g.densify_ring(rect(-10, 10, -10, 10), 2 * DEG)
    hole = g.densify_ring(rect(-3, 3, -3, 3), 2 * DEG)
    verts, tris = g.triangulate_rings([outer, hole])
    with_hole = tri_area_sum(verts, tris)
    verts2, tris2 = g.triangulate_rings([outer])
    assert with_hole < tri_area_sum(verts2, tris2) * 0.95
    assert len(verts) == len(outer) + len(hole) and facing_out(verts, tris)


def test_triangulate_rings_of_collinear_points_is_empty():
    verts, tris = g.triangulate_rings([np.array([vec(0, 0), vec(0, 1), vec(0, 2)])])
    assert len(tris) == 0 and len(verts) == 3


def test_build_meshes_end_to_end():
    polys = [
        source(10, 10, 20, 8),
        source(20, -30, 100, 6, begin=40.0, end=5.0),
        source(10, 0, 0, 0.0001),  # same plate and ages as the first, but far too small to draw
        g.SourcePolygon(20, np.array([vec(0, 0), vec(0, 0.00001), vec(0, 0.00002)]), 100.0, 0.0),  # a flat sliver
        g.SourcePolygon(20, np.array([vec(0, 0), vec(1, 1)]), 100.0, 0.0),  # not a polygon at all
    ]
    mesh, lines, stats = g.build_meshes(polys, {10: 0, 20: 1}, max_age=1000)
    assert stats == {"polygons": 5, "pieces": 3, "kept": 2, "skipped_small": 1, "skipped_degenerate": 1}
    assert set(mesh.plate.tolist()) == {0, 1}
    assert mesh.positions.shape[1] == 3 and len(mesh.validity) == len(mesh.positions)
    assert mesh.indices.max() < len(mesh.positions) and len(mesh.indices) % 3 == 0
    # validity is clamped to the model range and kept per vertex
    assert (mesh.validity[mesh.plate == 0] == [1000, 0]).all()
    assert (mesh.validity[mesh.plate == 1] == [40, 5]).all()
    # outlines are closed loops: every vertex appears exactly twice in the index list
    assert (np.bincount(lines.indices.astype(int)) == 2).all()


def test_build_meshes_merges_a_plates_overlapping_polygons_but_not_across_ages():
    overlap = [source(1, 0, 0, 8), source(1, 4, 4, 8)]
    mesh, lines, stats = g.build_meshes(overlap, {1: 0}, max_age=100)
    assert stats["pieces"] == 1 and stats["kept"] == 1
    different_ages = [source(1, 0, 0, 8, begin=50.0), source(1, 4, 4, 8, begin=80.0)]
    _m, _l, stats2 = g.build_meshes(different_ages, {1: 0}, max_age=100)
    assert stats2["pieces"] == 2


def test_build_meshes_outlines_include_holes():
    frame = [g.SourcePolygon(1, r, 1000.0, 0.0) for r in [rect(1, 6, -6, 6), rect(-6, -1, -6, 6), rect(-6, 6, -6, -1), rect(-6, 6, 1, 6)]]
    mesh, lines, stats = g.build_meshes(frame, {1: 0}, max_age=1000, simplify_tolerance=1e-4)
    assert stats["kept"] == 1
    loops = len(lines.indices) // 2
    assert loops == len(lines.positions)  # one edge per vertex, across two loops
    assert (np.bincount(lines.indices.astype(int)) == 2).all()


def test_build_meshes_with_nothing_to_draw():
    mesh, lines, stats = g.build_meshes([], {}, max_age=10)
    assert len(mesh.positions) == 0 and len(lines.indices) == 0 and stats["kept"] == 0


def test_build_meshes_skips_pieces_that_cannot_be_triangulated(monkeypatch):
    monkeypatch.setattr(g, "triangulate_rings", lambda rings: (np.vstack(rings), np.zeros((0, 3), dtype=np.int64)))
    mesh, _lines, stats = g.build_meshes([source(1, 10, 20, 8)], {1: 0}, max_age=10)
    assert stats["skipped_degenerate"] == 1 and len(mesh.positions) == 0
