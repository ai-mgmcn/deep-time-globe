"""Build the Drift binaries from a plate reconstruction model."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from dataclasses import dataclass

import numpy as np
import pygplates

from . import binfmt
from .geometry import build_meshes
from .rotations import compute_quaternions
from .sources import find_one, read_polygons

ATTRIBUTION = (
    "Plate model: Merdith et al. (2021), Earth-Science Reviews, CC BY 4.0. "
    "Coastlines and rotations: EarthByte / GPlates."
)


@dataclass(frozen=True)
class BuildConfig:
    max_age: int = 1000
    step: int = 5
    simplify_tolerance: float = 0.0008
    ring_step_deg: float = 1.0
    triangle_edge_deg: float = 3.0
    min_area_sr: float = 2e-7

    def ages(self) -> list[float]:
        if self.step <= 0 or self.max_age <= 0 or self.max_age % self.step:
            raise ValueError("max_age must be a positive multiple of step")
        return [float(a) for a in range(0, self.max_age + 1, self.step)]


def _remap(plates: np.ndarray, lookup: np.ndarray) -> np.ndarray:
    return lookup[plates.astype(np.int64)].astype(np.uint16) if len(plates) else plates.astype(np.uint16)


def build_container(rotation_paths: list[str], coast_path: str, config: BuildConfig) -> binfmt.Container:
    """Bake the plate model: one rotation per plate per time step, plus land and coastline meshes."""
    ages = config.ages()
    rotation_model = pygplates.RotationModel(rotation_paths)
    coast = read_polygons(coast_path)

    plate_ids = sorted({p.plate_id for p in coast})
    if len(plate_ids) > 65535:
        raise ValueError("too many plates for u16 indices")
    plate_index = {pid: i for i, pid in enumerate(plate_ids)}

    mesh, lines, stats = build_meshes(
        coast,
        plate_index,
        max_age=config.max_age,
        simplify_tolerance=config.simplify_tolerance,
        ring_step_deg=config.ring_step_deg,
        triangle_edge_deg=config.triangle_edge_deg,
        min_area_sr=config.min_area_sr,
    )
    # Keep only the plates that something still uses after filtering, and renumber them.
    used = np.unique(np.concatenate([mesh.plate, lines.plate]))
    lookup = np.zeros(len(plate_ids) + 1, dtype=np.int64)
    lookup[used] = np.arange(len(used))
    kept_ids = [plate_ids[int(old)] for old in used]
    mesh.plate = _remap(mesh.plate, lookup)
    lines.plate = _remap(lines.plate, lookup)

    quats = compute_quaternions(rotation_model, kept_ids, ages)
    build_id = hashlib.sha1(json.dumps([kept_ids, config.step, config.max_age]).encode()).hexdigest()[:12]

    meta = {
        "format": "drift",
        "buildId": build_id,
        "step": config.step,
        "maxAge": config.max_age,
        "timeCount": len(ages),
        "plateCount": len(kept_ids),
        "plateIds": kept_ids,
        "attribution": ATTRIBUTION,
        "stats": stats,
    }
    return binfmt.Container(
        meta=meta,
        sections={
            "quats": binfmt.quantize(quats),
            "landPos": binfmt.quantize(mesh.positions),
            "landPlate": mesh.plate.astype("<u2"),
            "landValid": mesh.validity.reshape(-1).astype("<u2"),
            "landIndex": mesh.indices.astype("<u4"),
            "linePos": binfmt.quantize(lines.positions),
            "linePlate": lines.plate.astype("<u2"),
            "lineValid": lines.validity.reshape(-1).astype("<u2"),
            "lineIndex": lines.indices.astype("<u4"),
        },
    )


def resolve_model_files(model_dir: str) -> tuple[list[str], str]:
    rotation = find_one(os.path.join(model_dir, "Rotations"), ["*.rot"], "rotation file")
    coast = find_one(os.path.join(model_dir, "Coastlines"), ["*.gpmlz", "*.gpml"], "coastline file")
    return [rotation], coast


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="drift_pipeline", description=__doc__)
    parser.add_argument("--model-dir", required=True, help="Unzipped Merdith et al. 2021 model directory")
    parser.add_argument("--out", required=True, help="Output .bin path for the map")
    parser.add_argument("--max-age", type=int, default=BuildConfig.max_age)
    parser.add_argument("--step", type=int, default=BuildConfig.step)
    args = parser.parse_args(argv)
    config = BuildConfig(max_age=args.max_age, step=args.step)
    rotations, coast = resolve_model_files(args.model_dir)
    container = build_container(rotations, coast, config)
    data = binfmt.dumps(container)
    binfmt.write_atomic(args.out, data)
    stats = container.meta["stats"]
    print(
        f"wrote {args.out}: {len(data) / 1024:.0f} KiB, {container.meta['plateCount']} plates, "
        f"{container.meta['timeCount']} time steps, {stats['polygons']} source polygons -> {stats['kept']} merged pieces",
        file=sys.stderr,
    )
    return 0
