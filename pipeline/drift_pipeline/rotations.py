"""Plate rotations: one unit quaternion per plate per time step."""

from __future__ import annotations

import numpy as np
import pygplates

from .geometry import ecef_to_three


def quaternion_from_pole(pole_ecef: np.ndarray, angle_rad: float) -> np.ndarray:
    """(x, y, z, w) in three.js axes for a rotation of angle_rad about pole_ecef (ECEF unit vector)."""
    axis = ecef_to_three(np.asarray(pole_ecef, dtype=np.float64))
    half = 0.5 * angle_rad
    return np.concatenate([axis * np.sin(half), [np.cos(half)]])


def finite_rotation_to_quaternion(rotation: "pygplates.FiniteRotation") -> np.ndarray:
    if rotation.represents_identity_rotation():
        return np.array([0.0, 0.0, 0.0, 1.0])
    pole, angle = rotation.get_euler_pole_and_angle()
    return quaternion_from_pole(np.array(pole.to_xyz()), angle)


def enforce_continuity(quats: np.ndarray) -> np.ndarray:
    """Flip signs along the time axis so consecutive quaternions are in the same hemisphere.

    q and -q are the same rotation, but slerp between them would take the long way round.
    `quats` has shape (time, plate, 4); time index 0 is the present day.
    """
    out = np.array(quats, dtype=np.float64, copy=True)
    for t in range(1, out.shape[0]):
        dots = np.einsum("pi,pi->p", out[t - 1], out[t])
        out[t][dots < 0] *= -1.0
    return out


def compute_quaternions(
    rotation_model: "pygplates.RotationModel",
    plate_ids: list[int],
    ages: list[float],
) -> np.ndarray:
    """Absolute rotation of every plate at every age, relative to the model's anchor plate."""
    quats = np.zeros((len(ages), len(plate_ids), 4), dtype=np.float64)
    for ti, age in enumerate(ages):
        for pi, plate_id in enumerate(plate_ids):
            quats[ti, pi] = finite_rotation_to_quaternion(rotation_model.get_rotation(float(age), int(plate_id)))
    return enforce_continuity(quats)
