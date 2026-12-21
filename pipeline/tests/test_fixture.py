import os

import pytest

from drift_pipeline import binfmt, fixture

FIXTURES = os.path.join(os.path.dirname(__file__), "..", "..", "web", "tests", "fixtures")
COMMITTED = os.path.join(FIXTURES, "tiny.drift.bin")


def test_cli_writes_the_file(tmp_path):
    out = tmp_path / "t.bin"
    assert fixture.main([str(out)]) == 0
    assert binfmt.loads(out.read_bytes()).meta["plateCount"] == 2


def test_cli_usage(capsys):
    assert fixture.main([]) == 2
    assert "usage" in capsys.readouterr().err


def test_committed_fixture_is_current():
    """The file the TypeScript tests read must match what the code produces today."""
    if not os.path.exists(COMMITTED):
        pytest.skip("web fixtures not generated yet")
    with open(COMMITTED, "rb") as handle:
        assert handle.read() == binfmt.dumps(fixture.tiny_container())
