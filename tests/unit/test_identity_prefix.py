from __future__ import annotations

import pytest

from harness.schema import IDENTITY_PREFIX_ENV, identity_for


def test_default_prefix_is_swelive(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(IDENTITY_PREFIX_ENV, raising=False)
    assert identity_for("o__r-1") == "swelive:o__r-1"


def test_a_run_can_set_its_own_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(IDENTITY_PREFIX_ENV, "exp5:")
    assert identity_for("o__r-1") == "exp5:o__r-1"
