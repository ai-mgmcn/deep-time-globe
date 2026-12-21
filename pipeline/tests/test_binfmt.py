import os
import struct

import numpy as np
import pytest

from drift_pipeline import binfmt, fixture


def test_quantize_roundtrip_and_clipping():
    values = np.array([-1.0, -0.5, 0.0, 0.25, 1.0, 1.5])
    q = binfmt.quantize(values)
    assert q.dtype == np.dtype("<i2")
    assert q[-1] == 32767  # clipped
    back = binfmt.dequantize(q)
    assert np.allclose(back[:5], values[:5], atol=1 / 32767)


def test_roundtrip_all_dtypes():
    c = binfmt.Container(
        meta={"hello": "wörld"},
        sections={
            "a": np.array([1, -2, 3], dtype="<i2"),
            "b": np.array([4, 5], dtype="<u2"),
            "c": np.array([6, 7, 8, 9], dtype="<u4"),
        },
    )
    out = binfmt.loads(binfmt.dumps(c))
    assert out.meta == {"hello": "wörld"}
    for name in c.sections:
        assert np.array_equal(out.sections[name], c.sections[name])


def test_sections_are_four_byte_aligned():
    c = binfmt.Container(meta={}, sections={"a": np.array([1, 2, 3], dtype="<i2"), "b": np.array([1], dtype="<u4")})
    data = binfmt.dumps(c)
    header_len = struct.unpack("<I", data[8:12])[0]
    assert header_len % 4 == 0
    assert binfmt.loads(data).sections["b"][0] == 1


def test_tiny_fixture_roundtrips():
    c = fixture.tiny_container()
    out = binfmt.loads(binfmt.dumps(c))
    assert out.meta["plateIds"] == [101, 202]
    assert out.sections["quats"].size == 3 * 2 * 4


def test_unsupported_dtype_rejected():
    with pytest.raises(binfmt.FormatError):
        binfmt.dumps(binfmt.Container(meta={}, sections={"x": np.array([1.0])}))


def good():
    return binfmt.dumps(fixture.tiny_container())


@pytest.mark.parametrize(
    "mutate,message",
    [
        (lambda d: b"NOPE" + d[4:], "not a Drift file"),
        (lambda d: d[:6], "not a Drift file"),
        (lambda d: d[:4] + struct.pack("<HHI", 9, 0, 4) + d[12:], "unsupported version"),
        (lambda d: d[:12], "truncated header"),
        (lambda d: d[:8] + struct.pack("<I", 4) + b"xxxx" + d[12:], "bad header"),
        (lambda d: d[:8] + struct.pack("<I", 4) + b"\xff\xfe\xfd\xfc" + d[12:], "bad header"),
        (lambda d: d[:-4], "truncated"),
    ],
)
def test_malformed_files_are_rejected(mutate, message):
    with pytest.raises(binfmt.FormatError, match=message):
        binfmt.loads(mutate(good()))


def test_unknown_dtype_in_header():
    c = binfmt.Container(meta={}, sections={"a": np.array([1], dtype="<u2")})
    data = binfmt.dumps(c).replace(b'"u16"', b'"f64"')
    with pytest.raises(binfmt.FormatError, match="unknown dtype"):
        binfmt.loads(data)


def test_write_atomic_creates_dirs_and_replaces(tmp_path):
    target = tmp_path / "nested" / "out.bin"
    binfmt.write_atomic(str(target), b"one")
    binfmt.write_atomic(str(target), b"two")
    assert target.read_bytes() == b"two"
    assert [p.name for p in target.parent.iterdir()] == ["out.bin"]  # no temp files left


def test_write_atomic_cleans_up_when_replace_fails(tmp_path, monkeypatch):
    def boom(src, dst):
        raise OSError("disk on fire")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        binfmt.write_atomic(str(tmp_path / "out.bin"), b"x")
    assert list(tmp_path.iterdir()) == []


def test_write_atomic_survives_missing_temp(tmp_path, monkeypatch):
    def boom(src, dst):
        os.unlink(src)
        raise OSError("vanished")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        binfmt.write_atomic(str(tmp_path / "out.bin"), b"x")
