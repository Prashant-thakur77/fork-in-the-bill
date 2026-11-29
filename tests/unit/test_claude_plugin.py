"""The Claude Code plugin in plugins/flagsmith-experiments/ and the marketplace that lists it.

A plugin cannot load files outside its own folder, so the plugin carries a copy of each skill's
runtime files (SKILL.md, scripts/, references/). These tests fail when a copy drifts from its
source under skills/ (flagsmith-preregistered-rollout and flagsmith-flag-hygiene), and when the
MCP config stops passing the server's variables through from the environment or holds a value
of its own.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
PLUGIN = ROOT / "plugins" / "flagsmith-experiments"
SKILLS = ("flagsmith-preregistered-rollout", "flagsmith-flag-hygiene")
RUNTIME = ("SKILL.md", "scripts", "references")
MCP_CONFIG_SRC = ROOT / "kit" / "mcp" / "src" / "config.ts"


def _runtime_files(skill: Path) -> dict[str, Path]:
    files: dict[str, Path] = {}
    for part in RUNTIME:
        path = skill / part
        if path.is_file():
            files[part] = path
        else:
            for f in sorted(path.rglob("*")):
                if f.is_file() and "__pycache__" not in f.parts:
                    files[f.relative_to(skill).as_posix()] = f
    return files


@pytest.mark.parametrize("name", SKILLS)
def test_skill_copy_matches_the_source(name: str) -> None:
    source = _runtime_files(ROOT / "skills" / name)
    copy_dir = PLUGIN / "skills" / name
    copy = {
        f.relative_to(copy_dir).as_posix(): f
        for f in sorted(copy_dir.rglob("*"))
        if f.is_file() and "__pycache__" not in f.parts
    }
    assert "SKILL.md" in source
    assert sorted(copy) == sorted(source), "the plugin's skill copy has different files"
    for rel, src in source.items():
        assert copy[rel].read_bytes() == src.read_bytes(), f"{rel} differs from the source skill"
        assert os.access(copy[rel], os.X_OK) == os.access(src, os.X_OK), f"{rel} executable bit differs"


def test_manifest_and_marketplace() -> None:
    manifest = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text())
    market = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text())
    assert manifest["name"] == "flagsmith-experiments"
    assert re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"])
    [entry] = market["plugins"]
    assert entry["name"] == manifest["name"]
    assert entry["source"] == "./plugins/flagsmith-experiments"
    assert "version" not in entry, "plugin.json carries the version"


def test_mcp_config_passes_every_server_variable_through_and_holds_no_value() -> None:
    config = json.loads((PLUGIN / ".mcp.json").read_text())
    assert set(config["mcpServers"]) == {"forkbill", "flagsmith"}
    official = config["mcpServers"]["flagsmith"]
    # Flagsmith's own MCP server: the hosted URL (OAuth in the client) unless FLAGSMITH_MCP_URL points
    # at a self-hosted one; no key is written into the plugin.
    assert official == {"type": "http", "url": "${FLAGSMITH_MCP_URL:-https://mcp.flagsmith.com}"}
    server = config["mcpServers"]["forkbill"]
    assert server["command"] == "npx"
    assert server["args"] == ["-y", "forkbill-mcp@0.3.0"]
    env = server["env"]
    for name, value in env.items():
        assert value == f"${{{name}:-}}", f"{name} must be passed through, not set"
    read_by_server = set(re.findall(r'"((?:FLAGSMITH|FORKBILL)_[A-Z_]+)"', MCP_CONFIG_SRC.read_text()))
    assert read_by_server, "no variable names found in kit/mcp/src/config.ts"
    assert set(env) == read_by_server
