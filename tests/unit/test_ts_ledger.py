"""The TypeScript ledger (kit/ts/src/ledger.ts) writes records this package verifies and extends.

kit/ts/test/fixtures/ledger-ts.jsonl is written by that code (kit/ts/test/ledger.test.ts checks
it reproduces the file byte for byte), with payloads where a naive JSON encoder and Python's
canonical form disagree: small and large floats, -0, escapes, U+2028 and non-BMP keys.
"""

import json
import shutil
from pathlib import Path

from harness.schema import LedgerKind
from integrity.canonical import canonical_json, record_hash
from integrity.ledger import Ledger
from integrity.verify_ledger import verify

FIXTURE = Path(__file__).resolve().parents[2] / "kit" / "ts" / "test" / "fixtures" / "ledger-ts.jsonl"


def test_ledger_written_by_typescript_verifies() -> None:
    report = verify(FIXTURE)
    assert report.ok, report.errors
    assert report.records == 5


def test_typescript_payloads_are_already_canonical() -> None:
    for line in FIXTURE.read_text(encoding="utf-8").split("\n"):
        if not line:
            continue
        rec = json.loads(line)
        start = line.index('"payload":') + len('"payload":')
        end = line.index(',"prev_hash":')
        assert line[start:end].encode("utf-8") == canonical_json(rec["payload"])
        assert rec["hash"] == record_hash(rec["prev_hash"], rec["payload"])


def test_python_appends_to_a_typescript_ledger(tmp_path: Path) -> None:
    path = tmp_path / "ledger.jsonl"
    shutil.copy(FIXTURE, path)
    rec = Ledger(path).append(LedgerKind.config, {"event": "from_python", "share": 50.0})
    assert rec.seq == 5
    assert verify(path).ok
