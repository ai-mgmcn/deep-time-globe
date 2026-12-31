import struct
import sys
import types

import numpy as np
import pytest

from drift_pipeline import relief
from drift_pipeline.relief import (
    HEADER_SIZE,
    MAX_HEIGHT_M,
    ReliefFormatError,
    area_mean,
    build,
    decode_heights,
    encode_heights,
    main,
    pack_relief,
    read_relief,
    read_source,
    unpack_relief,
    write_relief,
)


class TestAreaMean:
    def test_exact_blocks_are_averaged(self):
        grid = np.arange(16, dtype=np.float64).reshape(4, 4)
        out = area_mean(grid, 2, 2)
        assert out.shape == (2, 2)
        assert out[0, 0] == pytest.approx(np.mean([0, 1, 4, 5]))
        assert out[1, 1] == pytest.approx(np.mean([10, 11, 14, 15]))

    def test_same_size_is_unchanged(self):
        grid = np.array([[1.0, 2.0], [3.0, 4.0]])
        assert np.allclose(area_mean(grid, 2, 2), grid)

    def test_fractional_ratio_keeps_the_mean_and_the_range(self):
        rng = np.random.default_rng(1)
        grid = rng.uniform(0, 100, size=(37, 53))
        out = area_mean(grid, 10, 14)
        assert out.min() >= 0 and out.max() <= 100
        # Every output cell covers the same area, so the overall mean is preserved.
        assert out.mean() == pytest.approx(grid.mean(), rel=1e-9)

    def test_a_constant_stays_constant(self):
        assert np.allclose(area_mean(np.full((9, 11), 7.5), 4, 5), 7.5)

    def test_below_sea_level_counts_as_zero(self):
        grid = np.array([[-500.0, 100.0], [-500.0, 100.0]])
        assert np.allclose(area_mean(grid, 1, 1), 50.0)

    def test_nan_counts_as_zero_instead_of_poisoning_neighbors(self):
        grid = np.array([[np.nan, 100.0], [100.0, 100.0]])
        assert np.allclose(area_mean(grid, 1, 1), 75.0)

    def test_places_stay_where_they_are(self):
        grid = np.zeros((8, 16))
        grid[0:2, 12:16] = 1000.0  # north-east corner
        out = area_mean(grid, 4, 8)
        assert out[0, 7] == pytest.approx(1000.0)
        assert out[3, 0] == 0.0

    def test_reads_rows_lazily_from_anything_sliceable(self):
        class Lazy:
            shape = (6, 6)

            def __init__(self):
                self.reads = []

            def __getitem__(self, key):
                self.reads.append((key.start, key.stop))
                return np.ones((key.stop - key.start, 6))

        lazy = Lazy()
        assert np.allclose(area_mean(lazy, 2, 2), 1.0)
        assert max(stop - start for start, stop in lazy.reads) <= 3

    @pytest.mark.parametrize(
        "args",
        [(np.zeros(5), 1, 1), (np.zeros((4, 4)), 0, 2), (np.zeros((4, 4)), 2, 0), (np.zeros((4, 4)), 5, 2), (np.zeros((4, 4)), 2, 5)],
    )
    def test_rejects_bad_sizes(self, args):
        with pytest.raises(ValueError):
            area_mean(*args)


class TestEncoding:
    def test_known_values(self):
        heights = np.array([-100.0, 0.0, 1625.0, 6500.0, 9000.0])
        # 1625 / 6500 = 0.25, whose square root is 0.5.
        assert encode_heights(heights).tolist() == [0, 0, 128, 255, 255]

    def test_round_trip_is_close_and_finest_on_low_ground(self):
        heights = np.linspace(0, MAX_HEIGHT_M, 2001)
        back = decode_heights(encode_heights(heights))
        error = np.abs(back - heights)
        assert error.max() < 30
        assert error[heights < 500].max() < 8

    def test_decode_top_value(self):
        assert decode_heights(np.uint8(255)) == pytest.approx(MAX_HEIGHT_M)
        assert decode_heights(np.uint8(0)) == 0.0

    def test_custom_top(self):
        assert encode_heights(np.array([1000.0]), 1000.0).tolist() == [255]

    @pytest.mark.parametrize("top", [0, -5, float("nan")])
    def test_rejects_a_bad_top(self, top):
        with pytest.raises(ValueError):
            encode_heights(np.array([1.0]), top)


class TestFile:
    def values(self):
        return np.arange(12, dtype=np.uint8).reshape(3, 4)

    def test_header_layout(self):
        blob = pack_relief(self.values())
        assert blob[:4] == b"RELF"
        assert struct.unpack_from("<HHIIf", blob, 4) == (1, 0, 4, 3, MAX_HEIGHT_M)
        assert len(blob) == HEADER_SIZE + 12 == 32
        assert blob[HEADER_SIZE:] == bytes(range(12))

    def test_round_trip_through_a_file(self, tmp_path):
        path = tmp_path / "relief.bin"
        size = write_relief(path, self.values(), 5000.0)
        assert size == path.stat().st_size
        grid, top = read_relief(path)
        assert np.array_equal(grid, self.values())
        assert top == 5000.0

    @pytest.mark.parametrize("bad", [np.zeros(4, dtype=np.uint8), np.zeros((2, 2), dtype=np.float32)])
    def test_rejects_bad_grids(self, bad):
        with pytest.raises(ValueError):
            pack_relief(bad)

    def test_rejects_malformed_files(self):
        good = pack_relief(self.values())
        with pytest.raises(ReliefFormatError, match="not a relief file"):
            unpack_relief(b"RELF")
        with pytest.raises(ReliefFormatError, match="not a relief file"):
            unpack_relief(b"XXXX" + good[4:])
        with pytest.raises(ReliefFormatError, match="version"):
            unpack_relief(good[:4] + struct.pack("<H", 2) + good[6:])
        with pytest.raises(ReliefFormatError, match="wrong length"):
            unpack_relief(good[:-1])
        with pytest.raises(ReliefFormatError, match="wrong length"):
            unpack_relief(good + b"\x00")
        zero_width = struct.pack("<4sHHIIf", b"RELF", 1, 0, 0, 3, 100.0)
        with pytest.raises(ReliefFormatError, match="invalid"):
            unpack_relief(zero_width)
        no_top = struct.pack("<4sHHIIf", b"RELF", 1, 0, 2, 2, 0.0) + bytes(4)
        with pytest.raises(ReliefFormatError, match="invalid"):
            unpack_relief(no_top)


class TestBuildAndSource:
    def test_build_makes_the_requested_grid(self):
        source = np.zeros((40, 80))
        source[:20, 40:] = 3250.0  # north-east quarter
        out = build(source, width=8, height=4, max_height_m=6500.0)
        assert out.shape == (4, 8) and out.dtype == np.uint8
        assert out[0, 7] == 180  # sqrt(0.5) * 255, rounded
        assert out[3, 0] == 0

    def test_read_source_uses_tifffile(self, tmp_path, monkeypatch):
        calls = {}

        class FakePage:
            shape = (2, 3)

        class FakeTiff:
            pages = [FakePage()]

            def __init__(self, path):
                calls["path"] = path

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def asarray(self):
                return np.ones((2, 3), dtype=np.float32)

        monkeypatch.setitem(sys.modules, "tifffile", types.SimpleNamespace(TiffFile=FakeTiff))
        grid = read_source(tmp_path / "x.tif")
        assert grid.shape == (2, 3)
        assert calls["path"] == str(tmp_path / "x.tif")

    def test_read_source_rejects_multiband(self, monkeypatch):
        class FakePage:
            shape = (3, 2, 2)

        class FakeTiff:
            pages = [FakePage()]

            def __init__(self, path):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        monkeypatch.setitem(sys.modules, "tifffile", types.SimpleNamespace(TiffFile=FakeTiff))
        with pytest.raises(ValueError, match="single-band"):
            read_source("x.tif")

    def test_main_writes_the_file(self, tmp_path, monkeypatch, capsys):
        source = np.zeros((20, 40), dtype=np.float32)
        source[0:10, 20:40] = 2000.0
        monkeypatch.setattr(relief, "read_source", lambda path: source)
        out = tmp_path / "relief.bin"
        code = main(["--source", "ignored.tif", "--out", str(out), "--width", "8", "--height", "4"])
        assert code == 0
        grid, top = read_relief(out)
        assert grid.shape == (4, 8) and top == MAX_HEIGHT_M
        assert grid[0, 7] > 0 and grid[3, 0] == 0
        assert "8x4" in capsys.readouterr().out

    def test_main_requires_arguments(self):
        with pytest.raises(SystemExit):
            main([])


def _tiny_grid() -> np.ndarray:
    return (np.arange(32, dtype=np.uint16).reshape(4, 8) * 8).astype(np.uint8)


def test_the_tiny_file_the_web_tests_read_is_exactly_what_the_writer_makes():
    # The TypeScript decoder is tested against this same file, so the two sides cannot drift apart.
    from pathlib import Path

    fixture = Path(__file__).resolve().parents[2] / "web" / "tests" / "fixtures" / "tiny.relief.bin"
    assert fixture.read_bytes() == pack_relief(_tiny_grid(), 6500.0)


def test_cells_with_no_value_become_sea_level_instead_of_garbage():
    heights = np.array([[np.nan, 100.0, np.inf, -np.inf]])
    values = encode_heights(heights, 6500.0)
    assert values[0, 0] == 0
    assert values[0, 1] > 0
    assert values[0, 2] == 255
    assert values[0, 3] == 0
