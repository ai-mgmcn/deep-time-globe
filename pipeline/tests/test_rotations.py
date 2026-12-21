import numpy as np
import pygplates
import pytest

from drift_pipeline import geometry as g
from drift_pipeline import rotations as r

from .conftest import ROT_TEXT


def rotate(q, v):
    x, y, z, w = q
    u = np.array([x, y, z])
    return v + 2 * np.cross(u, np.cross(u, v) + w * v)


@pytest.fixture
def model(tmp_path):
    path = tmp_path / "m.rot"
    path.write_text(ROT_TEXT)
    return pygplates.RotationModel(str(path))


def test_identity_quaternion(model):
    assert np.allclose(r.finite_rotation_to_quaternion(model.get_rotation(0.0, 101)), [0, 0, 0, 1])


def test_quaternion_rotates_points_exactly_like_pygplates(model):
    for age in (5.0, 10.0, 17.0):
        for plate in (101, 202):
            fr = model.get_rotation(age, plate)
            q = r.finite_rotation_to_quaternion(fr)
            for lat, lon in [(10, 20), (-45, 130), (70, -80)]:
                expected = g.ecef_to_three(np.array((fr * pygplates.PointOnSphere(lat, lon)).to_xyz()))
                ecef = np.array(pygplates.PointOnSphere(lat, lon).to_xyz())
                assert np.allclose(rotate(q, g.ecef_to_three(ecef)), expected, atol=1e-9)


def test_quaternion_from_pole_is_unit_length():
    q = r.quaternion_from_pole(np.array([0.0, 0.0, 1.0]), 1.0)
    assert np.isclose(np.linalg.norm(q), 1.0)
    assert np.allclose(q[:3], [0, np.sin(0.5), 0])  # ECEF z (north) becomes three y


def test_enforce_continuity_flips_only_what_it_must():
    q = np.zeros((4, 2, 4))
    q[:, :, 3] = 1.0
    q[2, 0] *= -1  # plate 0 flips sign at t=2 and keeps the flipped sign from there on
    q[3, 0] *= -1
    out = r.enforce_continuity(q)
    assert (out[:, :, 3] > 0).all()
    assert np.allclose(out, np.broadcast_to([0, 0, 0, 1], out.shape))
    assert q[2, 0, 3] == -1  # input untouched


def test_compute_quaternions_shape_and_continuity(model):
    quats = r.compute_quaternions(model, [101, 202, 999], [0.0, 5.0, 10.0, 15.0, 20.0])
    assert quats.shape == (5, 3, 4)
    assert np.allclose(quats[:, 2], [0, 0, 0, 1])  # unknown plate: stays put
    assert np.allclose(np.linalg.norm(quats, axis=2), 1)
    dots = np.einsum("tpi,tpi->tp", quats[:-1], quats[1:])
    assert (dots >= 0).all()
