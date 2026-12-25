"""Static default configuration loader."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_DEFAULTS_PATH = Path(__file__).resolve().parents[1] / "data" / "defaults.json"


@lru_cache(maxsize=1)
def load_defaults() -> dict[str, Any]:
    return json.loads(_DEFAULTS_PATH.read_text(encoding="utf-8"))
