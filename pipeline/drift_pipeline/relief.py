"""Terrain heights for the globe: one small grid of land elevation, shared by every age.

The file is a plain equirectangular byte grid (little endian):

    bytes 0..3   magic b"RELF"
    bytes 4..5   format version (u16)
    bytes 6..7   reserved, zero
    bytes 8..11  width in pixels (u32)
    bytes 12..15 height in pixels (u32)
    bytes 16..19 height in metres that the byte value 255 stands for (f32)
    payload      width * height bytes, row-major

Row 0 is latitude +90 and the last row is -90; column 0 is longitude -180 and the last column +180.
Pixel centres: lon = -180 + (i + 0.5) * 360 / width, lat = 90 - (j + 0.5) * 180 / height.

A byte v stands for the elevation ``max_height * (v / 255) ** 2``: the square root spends the
byte's precision on the low ground, where the eye is most sensitive. Sea and everything below
sea level is 0.

Build it with (needs the optional ``relief`` extra, and an ETOPO 2022 GeoTIFF)::

    python -I -m drift_pipeline.relief --source ETOPO_2022_v1_60s_N90W180_bed.tif \\
        --out web/public/data/relief.bin
"""

from __future__ import annotations

import argparse
import struct
from pathlib import Path
from typing import Protocol, Sequence

import numpy as np

MAGIC = b"RELF"
VERSION = 1
WIDTH = 2048
HEIGHT = 1024
#: Elevation, in metres, that the largest byte value stands for. Higher ground is clamped to it.
MAX_HEIGHT_M = 6500.0

_HEADER = struct.Struct("<4sHHIIf")
HEADER_SIZE = _HEADER.size


class ReliefFormatError(ValueError):
    """Raised when a relief file is malformed."""


class Grid(Protocol):
    """What the resampler needs from a source: a shape and row slices (a numpy array fits)."""

    @property
    def shape(self) -> tuple[int, ...]: ...

    def __getitem__(self, key: slice) -> np.ndarray: ...


def _axis_weights(source: int, target: int) -> list[tuple[int, np.ndarray]]:
    """For each output cell: the first source cell it touches and the share of each cell it covers."""
    scale = source / target
    out: list[tuple[int, np.ndarray]] = []
    for k in range(target):
        lo, hi = k * scale, (k + 1) * scale
        first = int(np.floor(lo))
        last = min(int(np.ceil(hi)), source)
        edges = np.clip(np.arange(first, last + 1, dtype=np.float64), lo, hi)
        weights = np.diff(edges)
        out.append((first, weights / weights.sum()))
    return out


def area_mean(grid: Grid, height: int, width: int) -> np.ndarray:
    """Resample to ``height`` x ``width`` by averaging, weighting every source cell by how much of
    the output cell it covers. Negative values (below sea level) count as 0, so ground under the
    sea counts as sea level; a coastal cell is the average of its land and its sea, so the sea does
    pull it down. A cell with no value (NaN) is treated as 0 when the bytes are made (encode_heights).

    Rows are read a few at a time, so a source that can be sliced lazily is only read as needed.
    """
    if len(grid.shape) != 2:
        raise ValueError("the source must be a 2D grid")
    src_h, src_w = int(grid.shape[0]), int(grid.shape[1])
    if height < 1 or width < 1 or height > src_h or width > src_w:
        raise ValueError("the output must be no larger than the source, and at least 1 x 1")

    # First squeeze the rows: one output row at a time, so only a few source rows are held.
    rows = np.empty((height, src_w), dtype=np.float64)
    for j, (first, weights) in enumerate(_axis_weights(src_h, height)):
        chunk = np.maximum(np.asarray(grid[first : first + len(weights)], dtype=np.float64), 0.0)
        rows[j] = weights @ chunk

    # Then the columns, with the same weights.
    out = np.empty((height, width), dtype=np.float64)
    for i, (first, weights) in enumerate(_axis_weights(src_w, width)):
        out[:, i] = rows[:, first : first + len(weights)] @ weights
    return out


def encode_heights(heights_m: np.ndarray, max_height_m: float = MAX_HEIGHT_M) -> np.ndarray:
    """Elevation in metres -> bytes (square-root scaled, sea level and below = 0, clamped at the top)."""
    if not max_height_m > 0:
        raise ValueError("max_height_m must be positive")
    heights = np.nan_to_num(np.asarray(heights_m, dtype=np.float64), nan=0.0, posinf=max_height_m, neginf=0.0)
    ratio = np.clip(heights, 0.0, max_height_m) / max_height_m
    return np.rint(255.0 * np.sqrt(ratio)).astype(np.uint8)


def decode_heights(values: np.ndarray, max_height_m: float = MAX_HEIGHT_M) -> np.ndarray:
    """Bytes -> elevation in metres (the inverse of encode_heights, up to rounding)."""
    return max_height_m * (np.asarray(values, dtype=np.float64) / 255.0) ** 2


def pack_relief(values: np.ndarray, max_height_m: float = MAX_HEIGHT_M) -> bytes:
    """The whole file for a 2D byte grid."""
    grid = np.asarray(values)
    if grid.ndim != 2 or grid.dtype != np.uint8:
        raise ValueError("the grid must be 2D with dtype uint8")
    height, width = grid.shape
    header = _HEADER.pack(MAGIC, VERSION, 0, width, height, max_height_m)
    return header + np.ascontiguousarray(grid).tobytes()


def unpack_relief(data: bytes) -> tuple[np.ndarray, float]:
    """The byte grid and the height its top value stands for. Raises ReliefFormatError if malformed."""
    if len(data) < HEADER_SIZE:
        raise ReliefFormatError("not a relief file")
    magic, version, _reserved, width, height, max_height = _HEADER.unpack_from(data, 0)
    if magic != MAGIC:
        raise ReliefFormatError("not a relief file")
    if version != VERSION:
        raise ReliefFormatError(f"unsupported relief version {version}")
    if width < 1 or height < 1 or not max_height > 0:
        raise ReliefFormatError("relief header is invalid")
    if len(data) != HEADER_SIZE + width * height:
        raise ReliefFormatError("relief payload has the wrong length")
    grid = np.frombuffer(data, dtype=np.uint8, offset=HEADER_SIZE).reshape(height, width)
    return grid, float(max_height)


def write_relief(path: str | Path, values: np.ndarray, max_height_m: float = MAX_HEIGHT_M) -> int:
    """Write the file; returns its size in bytes."""
    blob = pack_relief(values, max_height_m)
    Path(path).write_bytes(blob)
    return len(blob)


def read_relief(path: str | Path) -> tuple[np.ndarray, float]:
    return unpack_relief(Path(path).read_bytes())


def read_source(path: str | Path) -> Grid:
    """Open an ETOPO 2022 GeoTIFF as a 2D array of elevations in metres, north at the top.

    Needs the optional ``relief`` extra (tifffile). Kept in one place so everything else runs
    without it. The file is compressed, so the whole grid is read into memory: about 1 GB for the
    60 arc-second world grid.
    """
    try:
        import tifffile
    except ImportError as error:  # pragma: no cover - message only
        raise SystemExit('Reading the source needs the "relief" extra: pip install -e "pipeline[relief]"') from error
    with tifffile.TiffFile(str(path)) as tif:
        page = tif.pages[0]
        if len(page.shape) != 2:
            raise ValueError("the source must be a single-band grid")
        return tif.asarray()


def build(source: Grid, width: int = WIDTH, height: int = HEIGHT, max_height_m: float = MAX_HEIGHT_M) -> np.ndarray:
    """Source elevations -> the byte grid that goes into the file."""
    return encode_heights(area_mean(source, height, width), max_height_m)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Bake land elevation into the relief file")
    parser.add_argument("--source", required=True, help="ETOPO 2022 60 arc-second bedrock GeoTIFF")
    parser.add_argument("--out", required=True, help="where to write relief.bin")
    parser.add_argument("--width", type=int, default=WIDTH)
    parser.add_argument("--height", type=int, default=HEIGHT)
    parser.add_argument("--max-height", type=float, default=MAX_HEIGHT_M, help="metres for the top byte value")
    args = parser.parse_args(argv)

    source = read_source(args.source)
    values = build(source, args.width, args.height, args.max_height)
    size = write_relief(args.out, values, args.max_height)
    print(f"wrote {args.out}: {args.width}x{args.height}, {size} bytes, highest cell {decode_heights(values.max(), args.max_height):.0f} m")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
