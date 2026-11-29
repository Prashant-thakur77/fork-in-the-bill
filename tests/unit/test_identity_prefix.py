from __future__ import annotations

import pytest

from harness.schema import IDENTITY_PREFIX_ENV, identity_for


def test_default_prefix_is_swelive(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(IDENTITY_PREFIX_ENV, raising=False)
    assert identity_for("o__r-1") == "swelive:o__r-1"


def test_a_run_can_set_its_own_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(IDENTITY_PREFIX_ENV, "exp5:")
    assert identity_for("o__r-1") == "exp5:o__r-1"


def test_routing_flag_defaults_and_can_be_set_per_run(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:  # type: ignore[no-untyped-def]
    import json

    from harness.schema import ROUTING_FLAG_ENV, routing_flag, run_routing_flag

    monkeypatch.delenv(ROUTING_FLAG_ENV, raising=False)
    assert routing_flag() == "agent_routing"
    monkeypatch.setenv(ROUTING_FLAG_ENV, "agent_routing_exp5")
    assert routing_flag() == "agent_routing_exp5"
    assert run_routing_flag(tmp_path) == "agent_routing"  # no meta.json: the default
    (tmp_path / "meta.json").write_text(json.dumps({"routing_flag": "agent_routing_exp5"}))
    assert run_routing_flag(tmp_path) == "agent_routing_exp5"
