import os

import numpy as np
import pygplates
import pytest

from drift_pipeline import binfmt, build, sources

from .conftest import ll, make_feature, square


def test_read_polygons_keeps_polygons_only(tmp_path):
    line = pygplates.PolylineOnSphere([ll(0, 0), ll(10, 10)])
    features = [make_feature(7, square(0, 0)), make_feature(8, line)]
    path = tmp_path / "f.gpml"
    pygplates.FeatureCollection(features).write(str(path))
    polys = sources.read_polygons(str(path))
    assert [p.plate_id for p in polys] == [7]
    assert np.allclose(np.linalg.norm(polys[0].ring, axis=1), 1)
    assert polys[0].end == float("-inf") or polys[0].end <= 0


def test_find_one(tmp_path):
    (tmp_path / "a.rot").write_text("")
    assert sources.find_one(str(tmp_path), ["*.rot"], "rotation").endswith("a.rot")
    (tmp_path / "b.rot").write_text("")
    with pytest.raises(FileNotFoundError, match="more than one"):
        sources.find_one(str(tmp_path), ["*.rot"], "rotation")
    with pytest.raises(FileNotFoundError, match="no coast"):
        sources.find_one(str(tmp_path), ["*.gpmlz"], "coast")


def test_config_validates_ages():
    assert build.BuildConfig(max_age=20, step=10).ages() == [0.0, 10.0, 20.0]
    for bad in (dict(max_age=21, step=10), dict(max_age=0, step=5), dict(max_age=10, step=0)):
        with pytest.raises(ValueError):
            build.BuildConfig(**bad).ages()


def test_build_container_end_to_end(model_dir):
    rotations, coast = build.resolve_model_files(str(model_dir))
    container = build.build_container(rotations, coast, build.BuildConfig(max_age=20, step=10))
    meta, s = container.meta, container.sections
    assert meta["plateIds"] == [101, 202]  # the tiny plate-202 polygon is gone, the big one stays
    assert meta["timeCount"] == 3 and meta["plateCount"] == 2
    assert s["quats"].size == 3 * 2 * 4
    assert s["landPlate"].max() == 1
    assert s["landIndex"].max() < s["landPos"].size // 3
    # the baked file round-trips through the container format
    again = binfmt.loads(binfmt.dumps(container))
    assert np.array_equal(again.sections["landIndex"], s["landIndex"])


def test_build_container_drops_plates_whose_polygons_are_all_filtered(tmp_path):
    (tmp_path / "Rotations").mkdir()
    (tmp_path / "Coastlines").mkdir()
    (tmp_path / "Rotations" / "r.rot").write_text("101 0.0 90.0 0.0 0.0 0 !\n101 10.0 10.0 10.0 5.0 0 !\n")
    pygplates.FeatureCollection([make_feature(101, square(0, 0, 0.0001))]).write(str(tmp_path / "Coastlines" / "c.gpml"))
    rotations, coast = build.resolve_model_files(str(tmp_path))
    container = build.build_container(rotations, coast, build.BuildConfig(max_age=10, step=10))
    assert container.meta["plateCount"] == 0
    assert container.sections["landPos"].size == 0


def test_cli_writes_output(model_dir, tmp_path, capsys):
    out = tmp_path / "out" / "drift.bin"
    code = build.main(["--model-dir", str(model_dir), "--out", str(out), "--max-age", "20", "--step", "10"])
    assert code == 0
    assert binfmt.loads(out.read_bytes()).meta["maxAge"] == 20
    assert "wrote" in capsys.readouterr().err
    assert os.listdir(out.parent) == ["drift.bin"]


def test_too_many_plates_is_rejected(monkeypatch, model_dir):
    from drift_pipeline.geometry import SourcePolygon

    rotations, coast = build.resolve_model_files(str(model_dir))

    ring = np.eye(3)
    many = [SourcePolygon(i, ring, 10.0, 0.0) for i in range(65536)]
    monkeypatch.setattr(build, "read_polygons", lambda path: many)
    with pytest.raises(ValueError, match="too many plates"):
        build.build_container(rotations, coast, build.BuildConfig(max_age=10, step=10))
