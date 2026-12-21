"""Check the plate model against well-known published facts.

This does not prove the model is right (it is a scientific reconstruction, not an
observation). It shows that what Drift draws comes from the real data and agrees with
results that are widely published.

Usage:  .venv/bin/python -I tools/verify_model.py data/raw/merdith
"""

from __future__ import annotations

import os
import sys

import pygplates


def main(model_dir: str) -> int:
    rot = pygplates.RotationModel(os.path.join(model_dir, "Rotations", "1000_0_rotfile_Merdith_etal.rot"))

    def speed_mm_per_yr(plate: int, fixed: int, lat: float, lon: float) -> float:
        """Average speed of a point on `plate` relative to `fixed` over the last 5 million years."""
        moved = rot.get_rotation(5.0, plate, 0.0, fixed) * pygplates.PointOnSphere(lat, lon)
        return pygplates.GeometryOnSphere.distance(pygplates.PointOnSphere(lat, lon), moved) * 6371.0 / 5.0

    print("1) Plate speeds today (model, last 5 Myr) against published GPS and magnetic-anomaly values")
    for name, plate, fixed, lat, lon, published in [
        ("India vs Eurasia, at Delhi", 501, 301, 28.6, 77.2, "about 35-50 mm/yr"),
        ("South America vs Africa, 0N 25W", 201, 701, 0.0, -25.0, "about 30-40 mm/yr"),
        ("Australia vs Antarctica, 55S 140E", 801, 802, -55.0, 140.0, "about 60-70 mm/yr"),
        ("Pacific vs Africa, at Hawaii", 901, 701, 20.0, -156.0, "about 70-100 mm/yr"),
    ]:
        print(f"   {name:36s} model {speed_mm_per_yr(plate, fixed, lat, lon):4.0f} mm/yr    published {published}")

    print("\n2) India's journey north (latitude of the point that is Delhi today)")
    for age in (0, 20, 50, 70, 90, 120):
        lat, _ = (rot.get_rotation(float(age), 501) * pygplates.PointOnSphere(28.6, 77.2)).to_lat_lon()
        print(f"   {age:3d} million years ago: {lat:6.1f}")
    print("   Published: India collided with Asia about 50 million years ago, after crossing the equator from the south.")

    print("\n3) The Atlantic closing like a jigsaw (Brazil coast to Cameroon coast)")
    for age in (0, 50, 100, 120, 140, 160):
        sa = rot.get_rotation(float(age), 201) * pygplates.PointOnSphere(-7.0, -34.8)
        af = rot.get_rotation(float(age), 701) * pygplates.PointOnSphere(4.0, 9.0)
        print(f"   {age:3d} million years ago: {pygplates.GeometryOnSphere.distance(sa, af) * 6371.0:6.0f} km")
    print("   Published: the two coasts were joined about 130-140 million years ago.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
