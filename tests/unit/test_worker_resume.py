from __future__ import annotations

from pathlib import Path

from harness.schema import LedgerKind
from integrity.ledger import Ledger
from runner.worker import done_instance_ids


def test_done_ids_come_from_task_done_records_only(tmp_path: Path) -> None:
    led = Ledger(tmp_path / "ledger.jsonl")
    led.append(LedgerKind.config, {"event": "enqueue_validated", "ids": ["a", "b", "c"]})
    led.append(LedgerKind.task_done, {"identity": "swelive:a", "instance_id": "a", "solved": False})
    led.append(LedgerKind.event_sent, {"identity": "swelive:b", "instance_id": "b"})
    led.append(LedgerKind.task_done, {"identity": "swelive:c", "instance_id": "c", "solved": True})
    assert done_instance_ids(tmp_path) == {"a", "c"}


def test_no_ledger_means_nothing_done(tmp_path: Path) -> None:
    assert done_instance_ids(tmp_path) == set()
