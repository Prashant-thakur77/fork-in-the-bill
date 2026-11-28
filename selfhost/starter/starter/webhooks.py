"""Flagsmith environment webhooks: check the signature, keep a short record of the change.

Flagsmith signs each delivery with HMAC-SHA256 of the raw body under the webhook's secret and
sends the hex digest in `X-Flagsmith-Signature`. The body looks like:

    {"event_type": "FLAG_UPDATED",
     "data": {"changed_by": ..., "timestamp": ..., "new_state": {...}, "previous_state": {...}}}

where each state is a feature state: `feature.name`, `enabled`, `feature_state_value`,
`multivariate_feature_state_values`, `feature_segment` and `identity`. The record kept here
leaves out `changed_by` (an email address).
"""

from __future__ import annotations

import hashlib
import hmac
from collections.abc import Mapping
from typing import Any

SIGNATURE_HEADER = "X-Flagsmith-Signature"
MAX_BODY_BYTES = 256 * 1024


def signature(body: bytes, secret: str) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def verify(body: bytes, received: str | None, secret: str) -> bool:
    if not secret or not received:
        return False
    return hmac.compare_digest(signature(body, secret), received.strip().lower())


def _state(s: Any) -> dict[str, Any] | None:
    if not isinstance(s, Mapping):
        return None
    feature = s.get("feature")
    scope = "environment"
    if s.get("identity") is not None or s.get("identity_identifier") is not None:
        scope = "identity"
    elif s.get("feature_segment") is not None:
        scope = "segment"
    weights = []
    for mv in s.get("multivariate_feature_state_values") or []:
        if isinstance(mv, Mapping):
            opt = mv.get("multivariate_feature_option")
            weights.append(
                {
                    "option": opt.get("id") if isinstance(opt, Mapping) else opt,
                    "pct": mv.get("percentage_allocation"),
                }
            )
    value = s.get("feature_state_value")
    return {
        "feature": feature.get("name") if isinstance(feature, Mapping) else None,
        "enabled": s.get("enabled") if isinstance(s.get("enabled"), bool) else None,
        "value": None if value is None else str(value)[:200],
        "scope": scope,
        "weights": weights or None,
    }


def parse(payload: Any) -> dict[str, Any]:
    """The change record shown on the results page. Raises ValueError for an unknown shape."""
    if not isinstance(payload, Mapping) or not isinstance(payload.get("event_type"), str):
        raise ValueError("not a Flagsmith environment webhook")
    data = payload.get("data")
    if not isinstance(data, Mapping):
        raise ValueError("webhook has no data")
    after, before = _state(data.get("new_state")), _state(data.get("previous_state"))
    main = after or before
    if main is None:
        raise ValueError("webhook has no feature state")
    return {
        "event_type": str(payload["event_type"])[:40],
        "at": str(data.get("timestamp") or ""),
        "feature": main["feature"],
        "scope": main["scope"],
        "before": before,
        "after": after,
    }
