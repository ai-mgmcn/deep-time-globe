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

# The tables below mirror web/src/content/climate.ts (the places of the lava provinces, the glacial deposits
# and the ice lines drawn there). They are copied on purpose: this script must run without Node.
#
# (name, lat, lon, age in Ma, lowest and highest expected paleolatitude, where the expectation comes from)
# "plume" rows: a flood basalt erupts over its mantle plume, so its paleolatitude should be close to the
# plume's latitude today (hotspots drift a few degrees at most): Reunion 21 S, Tristan 37 S, Iceland 64.4 N
# (Wikipedia's articles on those hotspots; the Yellowstone plume, 44.6 N, is from common knowledge).
# "broad" rows: no source was retrieved; the window is a wide, textbook-sized guess.
ERUPTION_CHECKS = [
    ("Franklin, Victoria Island", 71.5, -110.0, 719.2, -30.0, 30.0, "broad: Sturtian glacial deposits formed at low latitudes"),
    ("Siberian Traps", 66.0, 95.0, 251.9, 55.0, 75.0, "broad: Siberia lay at high northern latitudes"),
    ("CAMP, Newark basin", 40.8, -74.3, 201.4, 0.0, 30.0, "broad: Newark Supergroup climate was subtropical and rainy"),
    ("CAMP, Morocco", 31.5, -6.5, 201.4, 0.0, 35.0, "broad: north of the equator in the middle of Pangaea"),
    ("CAMP, Amazon basin", -3.0, -56.0, 201.4, -20.0, 20.0, "broad: CAMP straddled the equator"),
    ("Karoo, southern Africa", -29.5, 28.8, 183.0, -70.0, -40.0, "broad: Gondwana at middle-to-high southern latitudes"),
    ("Ferrar, Transantarctic Mts", -77.5, 161.0, 183.0, -85.0, -50.0, "broad: Gondwana at middle-to-high southern latitudes"),
    ("Parana", -24.5, -52.0, 134.0, -49.0, -25.0, "plume: Tristan 37 S, plus or minus 12"),
    ("Etendeka", -20.5, 14.3, 134.0, -49.0, -25.0, "plume: Tristan 37 S, plus or minus 12"),
    ("Deccan Traps", 19.0, 74.0, 66.0, -35.0, -10.0, "plume: Reunion 21 S, plus or minus 12"),
    ("North Atlantic, E Greenland", 68.5, -32.0, 57.5, 52.0, 77.0, "plume: Iceland 64.4 N, plus or minus 12"),
    ("North Atlantic, Hebrides", 57.3, -6.3, 57.5, 52.0, 77.0, "plume: Iceland 64.4 N, plus or minus 12"),
    ("Columbia River Basalts", 45.5, -118.0, 16.3, 35.0, 55.0, "plume: Yellowstone 44.6 N, plus or minus 10"),
]

# Places where glacial deposits are known, the age, the paleolatitude window the literature gives, and the
# ice line drawn at that age (degrees; the globe ices over land poleward of it). Sources: Wikipedia's Late
# Ordovician glaciation and Late Paleozoic icehouse articles (retrieved 2026-12-21). The Cryogenian has no ice
# line any more: see GLACIAL_CHECKS.
ICE_CHECKS = [
    ("Al Kufrah Basin (Sahara)", 24.5, 23.0, 445.0, -90.0, -55.0, 52.0, "'polar latitudes', Gondwana at the South Pole"),
    ("Sydney Basin", -33.9, 151.2, 280.0, -75.0, -55.0, 63.0, "about 60-70 S in the Early-Middle Permian"),
    ("Southern Africa (Karoo basin)", -30.0, 24.0, 315.0, -90.0, -50.0, 56.0, "ice sheets spread from southern Africa 330-310 Ma; no latitude given"),
]

# The Cryogenian glacial deposits the globe marks (web/src/content/climate.ts, GLACIAL_DEPOSITS): where each
# sat at the age given, against the paleolatitude the literature gives. A window of None means that no
# published latitude was retrieved: the row is printed for information only.
# Source for the windows: Hoffman et al. 2017, Science Advances 3, e1600983 (PMC5677351): Rapitan, "a
# subtropical paleolatitude ... at the Sturtian glacial onset" (the Yukon volcanics: 21 +/- 3 N); the Marinoan
# periglacial sand sea of South Australia at 7-14 degrees; the Nantuo Formation at about 33 N (a value the
# review says "requires a different explanation"); the Marinoan cap-dolostone figure puts West Africa at 65 S;
# Hoffman, Kaufman and Halverson (1998) call the Namibian platform "tropical" (title); Wikipedia's Snowball
# Earth article: the Oman record is constrained to 13 N. "broad" rows are a wide, textbook-sized guess.
GLACIAL_CHECKS = [
    ("Rapitan Group, Mackenzie Mts", 64.8, -131.0, 716.0, 5.0, 40.0, "Hoffman 2017: subtropical at the Sturtian onset (Yukon volcanics 21 +/- 3 N)"),
    ("Chuos Formation, Otavi platform", -19.5, 17.0, 700.0, -30.0, 30.0, "Hoffman et al. 1998: a Neoproterozoic tropical platform"),
    ("Pocatello Formation, Idaho", 42.6, -112.3, 700.0, 0.0, 40.0, "broad: western Laurentia, subtropical at the Sturtian onset (as the Rapitan Group)"),
    ("Ghubrah Formation, Jebel Akhdar", 23.2, 57.5, 700.0, 0.0, 25.0, "Wikipedia: the Oman record is constrained to 13 N (plus or minus 12)"),
    ("Sturt Formation, Adelaide Superbasin", -32.0, 138.8, 700.0, None, None, "no published latitude retrieved"),
    ("Elatina Formation, Flinders Ranges", -31.4, 138.6, 640.0, 0.0, 20.0, "Hoffman 2017: periglacial sand sea, South Australia, 7-14 degrees"),
    ("Ghaub Formation, Otavi platform", -19.4, 17.5, 639.3, -30.0, 30.0, "Hoffman et al. 1998: a Neoproterozoic tropical platform"),
    ("Nantuo Formation, Yangtze block", 27.7, 108.6, 636.0, 20.0, 45.0, "Hoffman 2017: about 33 N (the review calls this value unusual)"),
    ("Smalfjord Formation, Varanger", 70.2, 29.5, 640.0, None, None, "no published latitude retrieved"),
    ("Wilsonbreen Formation, Svalbard", 79.3, 17.0, 640.0, None, None, "no published latitude retrieved"),
    ("Ice Brook Formation, Mackenzie Mts", 65.0, -129.5, 650.0, None, None, "no published latitude retrieved"),
    ("Jbeliat Group, Taoudeni Basin", 20.6, -13.0, 635.0, -85.0, -45.0, "Hoffman 2017 (Fig. 23): West Africa at 65 S for the Marinoan cap dolostone"),
]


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

    coast_features = list(pygplates.FeatureCollection(os.path.join(model_dir, "Coastlines", "shapes_coastlines_Merdith_et_al_v2.gpmlz")))
    static_features = list(pygplates.FeatureCollection(os.path.join(model_dir, "StaticPolygons", "shapes_static_polygons_Merdith_etal.gpml")))

    def plate_at(lat: float, lon: float):
        """The plate that holds this present-day point, and whether it is on land in the coastline map (as the globe sees it)."""
        point = pygplates.PointOnSphere(lat, lon)
        for features, on_land in ((coast_features, True), (static_features, False)):
            for feature in features:
                if on_land and not feature.is_valid_at_time(0.0):
                    continue
                for geometry in feature.get_geometries():
                    if isinstance(geometry, pygplates.PolygonOnSphere) and geometry.is_point_in_polygon(point):
                        return int(feature.get_reconstruction_plate_id()), on_land
        return None, False

    def paleolatitude(plate: int, lat: float, lon: float, age: float) -> float:
        moved = rot.get_rotation(age, plate) * pygplates.PointOnSphere(lat, lon)
        return moved.to_lat_lon()[0]

    def verdict(value: float, low: float, high: float) -> str:
        outside = max(low - value, value - high, 0.0)
        if outside == 0.0:
            return "ok"
        return f"near ({outside:.0f} deg outside)" if outside <= 15.0 else f"MISMATCH ({outside:.0f} deg outside)"

    print("\n4) Where the lava provinces sat when they erupted (paleolatitude of each place, model against expectation)")
    for name, lat, lon, age, low, high, basis in ERUPTION_CHECKS:
        plate, on_land = plate_at(lat, lon)
        if plate is None:
            print(f"   {name:30s} {age:6.1f} Ma: NO PLATE FOUND at this place")
            continue
        value = paleolatitude(plate, lat, lon, age)
        land = "" if on_land else "   (NOT on land in the coastline map: the globe will skip it)"
        print(f"   {name:30s} {age:6.1f} Ma  plate {plate:5d}  model {value:6.1f}  expected {low:6.1f}..{high:6.1f}  {verdict(value, low, high)}{land}")
        print(f"   {'':30s} {basis}")

    print("\n5) Where glacial deposits sat, against the ice line the globe draws (land poleward of the line is iced)")
    for name, lat, lon, age, low, high, line, basis in ICE_CHECKS:
        plate, on_land = plate_at(lat, lon)
        if plate is None:
            print(f"   {name:34s} {age:6.1f} Ma: NO PLATE FOUND at this place")
            continue
        value = paleolatitude(plate, lat, lon, age)
        covered = abs(value) >= line
        print(f"   {name:34s} {age:6.1f} Ma  plate {plate:5d}  model {value:6.1f}  expected {low:6.1f}..{high:6.1f}  {verdict(value, low, high)};"
              f" ice line {line:.0f}: {'iced' if covered else 'NOT iced'}")
        print(f"   {'':34s} {basis}")

    print("\n6) Where the Cryogenian glacial deposits sat (paleolatitude at the age of each, model against the literature)")
    for name, lat, lon, age, low, high, basis in GLACIAL_CHECKS:
        plate, on_land = plate_at(lat, lon)
        if plate is None:
            print(f"   {name:36s} {age:6.1f} Ma: NO PLATE FOUND at this place")
            continue
        value = paleolatitude(plate, lat, lon, age)
        land = "" if on_land else "   (NOT on land in the coastline map: the globe will skip it)"
        if low is None or high is None:
            print(f"   {name:36s} {age:6.1f} Ma  plate {plate:5d}  model {value:6.1f}  expected (none retrieved)  for information{land}")
        else:
            print(f"   {name:36s} {age:6.1f} Ma  plate {plate:5d}  model {value:6.1f}  expected {low:6.1f}..{high:6.1f}  {verdict(value, low, high)}{land}")
        print(f"   {'':36s} {basis}")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
