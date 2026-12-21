"""The Drift binary container.

Layout (little endian):

    bytes 0..3   magic b"DRFT"
    bytes 4..5   format version (u16)
    bytes 6..7   reserved, zero
    bytes 8..11  header length in bytes (u32), a multiple of 4
    header       UTF-8 JSON, right-padded with spaces
    payload      sections, each aligned to 4 bytes; offsets in the header are
                 relative to the start of the payload

All geometry is in three.js axes (x = east at lon 90, y = north, z = lon 0).
Vectors and quaternion components are quantised to int16 (value * 32767).
"""

from __future__ import annotations

import json
import os
import struct
import tempfile
from dataclasses import dataclass, field

import numpy as np

MAGIC = b"DRFT"
VERSION = 1
QUANT = 32767.0

_DTYPES = {
    "i16": np.dtype("<i2"),
    "u16": np.dtype("<u2"),
    "u32": np.dtype("<u4"),
}


class FormatError(ValueError):
    """Raised when a Drift file is malformed."""


@dataclass
class Container:
    meta: dict
    sections: dict[str, np.ndarray] = field(default_factory=dict)


def quantize(values: np.ndarray) -> np.ndarray:
    """Map floats in [-1, 1] to int16."""
    return np.clip(np.rint(np.asarray(values) * QUANT), -32767, 32767).astype("<i2")


def dequantize(values: np.ndarray) -> np.ndarray:
    return values.astype(np.float64) / QUANT


def _dtype_name(array: np.ndarray) -> str:
    for name, dt in _DTYPES.items():
        if array.dtype == dt:
            return name
    raise FormatError(f"unsupported dtype {array.dtype}")


def dumps(container: Container) -> bytes:
    sections_meta = []
    payload = bytearray()
    for name, array in container.sections.items():
        flat = np.ascontiguousarray(array).reshape(-1)
        dtype_name = _dtype_name(flat)
        while len(payload) % 4:
            payload.append(0)
        sections_meta.append(
            {"name": name, "dtype": dtype_name, "length": int(flat.size), "offset": len(payload)}
        )
        payload.extend(flat.tobytes())
    header = dict(container.meta)
    header["sections"] = sections_meta
    header_bytes = json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    header_bytes += b" " * (-len(header_bytes) % 4)
    return MAGIC + struct.pack("<HHI", VERSION, 0, len(header_bytes)) + header_bytes + bytes(payload)


def loads(data: bytes) -> Container:
    if len(data) < 12 or data[:4] != MAGIC:
        raise FormatError("not a Drift file")
    version, _reserved, header_len = struct.unpack("<HHI", data[4:12])
    if version != VERSION:
        raise FormatError(f"unsupported version {version}")
    header_end = 12 + header_len
    if header_end > len(data):
        raise FormatError("truncated header")
    try:
        header = json.loads(data[12:header_end].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise FormatError("bad header") from exc
    payload = memoryview(data)[header_end:]
    sections: dict[str, np.ndarray] = {}
    for entry in header.pop("sections"):
        dtype = _DTYPES.get(entry["dtype"])
        if dtype is None:
            raise FormatError(f"unknown dtype {entry['dtype']}")
        start = entry["offset"]
        end = start + entry["length"] * dtype.itemsize
        if end > len(payload):
            raise FormatError(f"section {entry['name']} is truncated")
        sections[entry["name"]] = np.frombuffer(payload[start:end], dtype=dtype).copy()
    return Container(meta=header, sections=sections)


def write_atomic(path: str, data: bytes) -> None:
    """Write via a temp file and rename, so readers never see a partial file."""
    directory = os.path.dirname(os.path.abspath(path))
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".drift-", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
