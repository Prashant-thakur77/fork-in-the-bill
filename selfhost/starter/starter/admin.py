"""A small client for the self-hosted Flagsmith Admin API (standard library only).

Authenticates with a Master API key (`Authorization: Api-Key ...`). Errors carry Flagsmith's own
response text and never the key.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any


class AdminError(RuntimeError):
    def __init__(self, method: str, path: str, status: int, body: str) -> None:
        self.method = method
        self.path = path
        self.status = status
        self.body = body
        super().__init__(f"Flagsmith answered {method} /{path} with HTTP {status}: {body[:500]}")


class Admin:
    def __init__(self, base_url: str, api_key: str, timeout: float = 15, redact: list[str] | None = None) -> None:
        self.base = base_url.rstrip("/") + "/"
        self._key = api_key
        self.timeout = timeout
        # Strings left out of error messages (the environment key appears in many paths).
        self._redact = [r for r in (redact or []) if r]

    def request(self, method: str, path: str, body: object | None = None) -> Any:
        path = path.lstrip("/")
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Authorization", f"Api-Key {self._key}")
        req.add_header("Accept", "application/json")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw = resp.read().decode() or ""
        except urllib.error.HTTPError as exc:
            body_text = exc.read().decode(errors="replace")
            raise AdminError(method, self._clean(path), exc.code, self._clean(body_text)) from None
        return json.loads(raw) if raw.strip() else None

    def _clean(self, text: str) -> str:
        for r in self._redact:
            text = text.replace(r, "<environment>")
        return text.replace(self._key, "<key>") if self._key else text

    def get(self, path: str) -> Any:
        return self.request("GET", path)

    def post(self, path: str, body: object | None = None) -> Any:
        return self.request("POST", path, body if body is not None else {})

    def patch(self, path: str, body: object) -> Any:
        return self.request("PATCH", path, body)

    def options(self, path: str) -> Any:
        return self.request("OPTIONS", path)

    def list(self, path: str) -> list[dict[str, Any]]:
        """Every row of a list endpoint, following DRF pagination when there is any."""
        out: list[dict[str, Any]] = []
        page: Any = self.get(path)
        while True:
            if isinstance(page, list):
                return out + page
            out += page.get("results", [])
            nxt = page.get("next")
            if not nxt:
                return out
            rel = nxt.split("/api/v1/", 1)[1]
            page = self.get(f"api/v1/{rel}")
