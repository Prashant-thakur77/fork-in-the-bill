"""Smoke test of selfhost/quickstart.sh from nothing (Docker; about 6 minutes; not run in CI).

    uv run pytest -m docker tests/integration/test_starter_quickstart.py

It tears down and recreates the compose project named in selfhost/.env (default
forkbill-selfhost), so run it where nothing else uses that project.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.docker
def test_quickstart_from_nothing_reaches_a_decision() -> None:
    if shutil.which("docker") is None:
        pytest.skip("no docker")
    proc = subprocess.run(
        [str(ROOT / "selfhost" / "starter" / "smoke.sh")],
        capture_output=True,
        text=True,
        timeout=1500,
        check=False,
    )
    assert proc.returncode == 0, proc.stdout[-4000:] + proc.stderr[-4000:]
    assert "SMOKE PASSED" in proc.stdout


def test_export_makes_a_folder_that_stands_alone(tmp_path: Path) -> None:
    dest = tmp_path / "my-experiments"
    subprocess.run([str(ROOT / "selfhost" / "starter" / "export.sh"), str(dest)], check=True, capture_output=True)
    for rel in (
        "Makefile",
        "README.md",
        "LICENSE",
        ".gitignore",
        "flagsmith/lib.sh",
        "selfhost/docker-compose.yml",
        "selfhost/bootstrap.sh",
        "selfhost/quickstart.sh",
        "selfhost/starter/Dockerfile",
        "selfhost/starter/registration.md",
        "selfhost/starter/experiment.json",
        "selfhost/starter/starter/app.py",
    ):
        assert (dest / rel).is_file(), rel
    assert not list(dest.rglob("__pycache__"))
    # Everything the scripts source or build from is inside the folder.
    assert 'source "$ROOT/flagsmith/lib.sh"' in (dest / "selfhost" / "bootstrap.sh").read_text()
    assert "build: ./starter" in (dest / "selfhost" / "docker-compose.yml").read_text()
    refused = subprocess.run([str(ROOT / "selfhost" / "starter" / "export.sh"), str(dest)], capture_output=True)
    assert refused.returncode == 1
