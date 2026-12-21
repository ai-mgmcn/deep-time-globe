"""Read plate polygons from a GPlates feature collection."""

from __future__ import annotations

import glob
import os

import numpy as np
import pygplates

from .geometry import SourcePolygon, ecef_to_three


def read_polygons(path: str) -> list[SourcePolygon]:
    polygons: list[SourcePolygon] = []
    for feature in pygplates.FeatureCollection(path):
        begin, end = feature.get_valid_time()
        plate_id = feature.get_reconstruction_plate_id()
        for geometry in feature.get_geometries():
            if not isinstance(geometry, pygplates.PolygonOnSphere):
                continue
            xyz = np.array([p.to_xyz() for p in geometry.get_points()], dtype=np.float64)
            polygons.append(SourcePolygon(int(plate_id), ecef_to_three(xyz), float(begin), float(end)))
    return polygons


def find_one(directory: str, patterns: list[str], what: str) -> str:
    """Return the single file in `directory` that matches one of `patterns`."""
    for pattern in patterns:
        hits = sorted(glob.glob(os.path.join(directory, pattern)))
        if len(hits) == 1:
            return hits[0]
        if len(hits) > 1:
            raise FileNotFoundError(f"more than one {what} in {directory}: {[os.path.basename(h) for h in hits]}")
    raise FileNotFoundError(f"no {what} found in {directory}")
