"""The registration file: the hypothesis and decision rule, hashed before the experiment exists.

The experiment's `hypothesis` field in Flagsmith is the hypothesis text followed by a line
`Registration sha256: <hex>`, so anyone with dashboard access can check the file against it.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path

HYPOTHESIS = ("<!-- hypothesis:start -->", "<!-- hypothesis:end -->")
DECISION = ("<!-- decision:start -->", "<!-- decision:end -->")
HASH_PREFIX = "Registration sha256: "
_HASH_LINE = re.compile(r"^Registration sha256: ([0-9a-f]{64})\s*$", re.MULTILINE)


class RegistrationError(ValueError):
    pass


@dataclass(frozen=True)
class DecisionRule:
    primary_metric: str
    variant: str
    planned_exposures: int
    threshold: float

    def describe(self) -> str:
        return (
            f"After {self.planned_exposures:,} exposed visitors, roll out {self.variant} if chance_to_win "
            f"for {self.primary_metric} is at least {self.threshold:g}; otherwise keep control."
        )


@dataclass(frozen=True)
class Registration:
    hypothesis: str
    rule: DecisionRule
    sha256: str

    def hypothesis_field(self) -> str:
        """The value stored in the experiment's `hypothesis` field."""
        return f"{self.hypothesis}\n\n{HASH_PREFIX}{self.sha256}"


def _between(text: str, markers: tuple[str, str], what: str) -> str:
    start, end = markers
    if start not in text or end not in text:
        raise RegistrationError(f"registration has no {start} ... {end} block ({what})")
    inner = text.split(start, 1)[1].split(end, 1)[0].strip()
    if not inner:
        raise RegistrationError(f"the {what} block is empty")
    return inner


def parse_rule(raw: str) -> DecisionRule:
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RegistrationError(f"decision block is not JSON: {exc}") from None
    if not isinstance(data, dict):
        raise RegistrationError("decision block must be a JSON object")
    try:
        rule = DecisionRule(
            primary_metric=str(data["primary_metric"]),
            variant=str(data["variant"]),
            planned_exposures=int(data["planned_exposures"]),
            threshold=float(data["roll_out_if_chance_to_win_at_least"]),
        )
    except KeyError as exc:
        raise RegistrationError(f"decision block is missing {exc}") from None
    if rule.planned_exposures <= 0:
        raise RegistrationError("planned_exposures must be positive")
    if not 0.5 <= rule.threshold < 1:
        raise RegistrationError("roll_out_if_chance_to_win_at_least must be in [0.5, 1)")
    return rule


def parse(raw: bytes) -> Registration:
    """Parse the file's exact bytes; the hash is over those bytes."""
    text = raw.decode("utf-8")
    return Registration(
        hypothesis=_between(text, HYPOTHESIS, "hypothesis"),
        rule=parse_rule(_between(text, DECISION, "decision")),
        sha256=hashlib.sha256(raw).hexdigest(),
    )


def load(path: str | Path) -> Registration:
    return parse(Path(path).read_bytes())


def recorded_hash(hypothesis_field: str | None) -> str | None:
    """The hash stored in an experiment's hypothesis field, if any."""
    if not hypothesis_field:
        return None
    found = _HASH_LINE.findall(hypothesis_field)
    return found[-1] if found else None
