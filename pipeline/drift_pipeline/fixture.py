"""A tiny, hand-written Drift container used to test the viewer's decoder.

Both the Python tests and the TypeScript tests read the file this produces, so
the two sides of the format cannot drift apart unnoticed.
"""

from __future__ import annotations

import sys

import numpy as np

from . import binfmt


def tiny_container() -> binfmt.Container:
    # Two plates, three time steps (0, 5, 10 Ma). Plate 0 stays put, plate 1 turns about +y.
    half = np.radians([0.0, 20.0, 40.0]) / 2
    quats = np.zeros((3, 2, 4))
    quats[:, :, 3] = 1.0
    quats[:, 1, 1] = np.sin(half)
    quats[:, 1, 3] = np.cos(half)
    meta = {
        "format": "drift",
        "buildId": "tinybuild000",
        "step": 5,
        "maxAge": 10,
        "timeCount": 3,
        "plateCount": 2,
        "plateIds": [101, 202],
        "attribution": "test fixture",
        "stats": {"polygons": 2, "kept": 2, "skipped_small": 0, "skipped_degenerate": 0},
    }
    sections = {
        "quats": binfmt.quantize(quats),
        # a triangle on plate 0 and a triangle on plate 1
        "landPos": binfmt.quantize(
            np.array([[0, 0, 1], [0, 0.6, 0.8], [0.6, 0, 0.8], [0, 0, -1], [0, -0.6, -0.8], [0.6, 0, -0.8]])
        ),
        "landPlate": np.array([0, 0, 0, 1, 1, 1], dtype="<u2"),
        "landValid": np.array([10, 0] * 3 + [10, 5] * 3, dtype="<u2"),
        "landIndex": np.array([0, 1, 2, 3, 4, 5], dtype="<u4"),
        "linePos": binfmt.quantize(np.array([[0, 0, 1], [0, 0.6, 0.8], [0.6, 0, 0.8]])),
        "linePlate": np.array([0, 0, 0], dtype="<u2"),
        "lineValid": np.array([10, 0] * 3, dtype="<u2"),
        "lineIndex": np.array([0, 1, 1, 2, 2, 0], dtype="<u4"),
    }
    return binfmt.Container(meta=meta, sections=sections)


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("usage: python -m drift_pipeline.fixture MAP.bin", file=sys.stderr)
        return 2
    binfmt.write_atomic(argv[0], binfmt.dumps(tiny_container()))
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main(sys.argv[1:]))
