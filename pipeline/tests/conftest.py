import numpy as np
import pygplates
import pytest

ROT_TEXT = """\
101 0.0 90.0 0.0 0.0 0 ! anchor-ish plate
101 10.0 30.0 40.0 5.0 0 !
101 20.0 30.0 40.0 12.0 0 !
202 0.0 90.0 0.0 0.0 101 !
202 20.0 10.0 20.0 3.0 101 !
"""


def ll(lat, lon):
    return pygplates.PointOnSphere(lat, lon)


def square(lat, lon, half=5.0):
    pts = [(lat - half, lon - half), (lat - half, lon + half), (lat + half, lon + half), (lat + half, lon - half)]
    return pygplates.PolygonOnSphere([ll(a, b) for a, b in pts])


def make_feature(plate_id, geometry, valid=None):
    feature = pygplates.Feature(pygplates.FeatureType.gpml_unclassified_feature)
    feature.set_geometry(geometry)
    feature.set_reconstruction_plate_id(plate_id)
    if valid:
        feature.set_valid_time(*valid)
    return feature


@pytest.fixture
def model_dir(tmp_path):
    (tmp_path / "Rotations").mkdir()
    (tmp_path / "Coastlines").mkdir()
    (tmp_path / "Rotations" / "test.rot").write_text(ROT_TEXT)
    features = [
        make_feature(101, square(10.0, 20.0)),
        make_feature(202, square(-20.0, 100.0, 8.0), valid=(15.0, pygplates.GeoTimeInstant.create_distant_future())),
        make_feature(202, square(0.0, -60.0, 0.0001)),  # far too small, gets filtered
    ]
    pygplates.FeatureCollection(features).write(str(tmp_path / "Coastlines" / "test.gpml"))
    return tmp_path


@pytest.fixture
def rng():
    return np.random.default_rng(1)
