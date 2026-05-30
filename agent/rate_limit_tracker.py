"""Rate limit tracking for inference API responses.

Captures rate-limit headers from provider responses and provides formatted
rendering for /usage and status bars.

Supported header families:

- Generic OpenAI-compatible ``x-ratelimit-*`` headers
- OpenAI Codex plan/quota headers exposed by ChatGPT/Codex responses:
  - ``x-codex-primary-used-percent`` + ``x-codex-primary-reset-after-seconds``
    → 5-hour window
  - ``x-codex-secondary-used-percent`` + ``x-codex-secondary-reset-after-seconds``
    → weekly window
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Mapping, Optional


@dataclass
class RateLimitBucket:
    """One generic rate-limit window (e.g. requests per minute)."""

    limit: int = 0
    remaining: int = 0
    reset_seconds: float = 0.0
    captured_at: float = 0.0  # time.time() when this was captured

    @property
    def used(self) -> int:
        return max(0, self.limit - self.remaining)

    @property
    def usage_pct(self) -> float:
        if self.limit <= 0:
            return 0.0
        return (self.used / self.limit) * 100.0

    @property
    def remaining_seconds_now(self) -> float:
        """Estimated seconds remaining until reset, adjusted for elapsed time."""
        elapsed = time.time() - self.captured_at
        return max(0.0, self.reset_seconds - elapsed)


@dataclass
class CodexQuotaWindow:
    """A Codex plan quota window expressed directly as used percent."""

    label: str = ""
    used_percent: float = 0.0
    reset_seconds: float = 0.0
    captured_at: float = 0.0

    @property
    def remaining_seconds_now(self) -> float:
        elapsed = time.time() - self.captured_at
        return max(0.0, self.reset_seconds - elapsed)

    @property
    def reset_at_timestamp(self) -> float:
        return time.time() + self.remaining_seconds_now


@dataclass
class RateLimitState:
    """Full rate-limit state parsed from response headers."""

    requests_min: RateLimitBucket = field(default_factory=RateLimitBucket)
    requests_hour: RateLimitBucket = field(default_factory=RateLimitBucket)
    tokens_min: RateLimitBucket = field(default_factory=RateLimitBucket)
    tokens_hour: RateLimitBucket = field(default_factory=RateLimitBucket)
    codex_primary: Optional[CodexQuotaWindow] = None
    codex_secondary: Optional[CodexQuotaWindow] = None
    captured_at: float = 0.0  # when the headers were captured
    provider: str = ""
    codex_plan_type: str = ""
    codex_active_limit: str = ""

    @property
    def has_data(self) -> bool:
        return self.captured_at > 0

    @property
    def age_seconds(self) -> float:
        if not self.has_data:
            return float("inf")
        return time.time() - self.captured_at

    @property
    def has_codex_quota(self) -> bool:
        return self.codex_primary is not None or self.codex_secondary is not None


@dataclass
class StatusBarRateLimitPart:
    label: str
    text: str
    percent: float


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _parse_codex_quota_window(
    lowered: Mapping[str, str],
    prefix: str,
    label: str,
    now: float,
) -> Optional[CodexQuotaWindow]:
    used = lowered.get(f"x-codex-{prefix}-used-percent")
    reset = lowered.get(f"x-codex-{prefix}-reset-after-seconds")
    if used is None and reset is None:
        return None
    return CodexQuotaWindow(
        label=label,
        used_percent=max(0.0, min(100.0, _safe_float(used))),
        reset_seconds=max(0.0, _safe_float(reset)),
        captured_at=now,
    )


def parse_rate_limit_headers(
    headers: Mapping[str, str],
    provider: str = "",
) -> Optional[RateLimitState]:
    """Parse provider rate-limit headers into a RateLimitState.

    Returns None if no supported headers are present.
    """
    lowered = {k.lower(): v for k, v in headers.items()}

    has_any_ratelimit = any(k.startswith("x-ratelimit-") for k in lowered)
    has_any_codex = any(k.startswith("x-codex-") for k in lowered)
    if not has_any_ratelimit and not has_any_codex:
        return None

    now = time.time()

    def _bucket(resource: str, suffix: str = "") -> RateLimitBucket:
        tag = f"{resource}{suffix}"
        return RateLimitBucket(
            limit=_safe_int(lowered.get(f"x-ratelimit-limit-{tag}")),
            remaining=_safe_int(lowered.get(f"x-ratelimit-remaining-{tag}")),
            reset_seconds=_safe_float(lowered.get(f"x-ratelimit-reset-{tag}")),
            captured_at=now,
        )

    return RateLimitState(
        requests_min=_bucket("requests"),
        requests_hour=_bucket("requests", "-1h"),
        tokens_min=_bucket("tokens"),
        tokens_hour=_bucket("tokens", "-1h"),
        codex_primary=_parse_codex_quota_window(lowered, "primary", "5h", now),
        codex_secondary=_parse_codex_quota_window(lowered, "secondary", "wk", now),
        captured_at=now,
        provider=provider,
        codex_plan_type=str(lowered.get("x-codex-plan-type", "") or ""),
        codex_active_limit=str(lowered.get("x-codex-active-limit", "") or ""),
    )


# ── Formatting ──────────────────────────────────────────────────────────


def _fmt_count(n: int) -> str:
    """Human-friendly number: 7999856 -> '8.0M', 33599 -> '33.6K', 799 -> '799'."""
    if n >= 1_000_000:
        return f"{n / 1_000_000:.1f}M"
    if n >= 10_000:
        return f"{n / 1_000:.1f}K"
    if n >= 1_000:
        return f"{n / 1_000:.1f}K"
    return str(n)


def _fmt_seconds(seconds: float) -> str:
    """Seconds -> human-friendly duration: '58s', '2m 14s', '58m 57s', '1h 2m'."""
    s = max(0, int(seconds))
    if s < 60:
        return f"{s}s"
    if s < 3600:
        m, sec = divmod(s, 60)
        return f"{m}m {sec}s" if sec else f"{m}m"
    h, remainder = divmod(s, 3600)
    m = remainder // 60
    return f"{h}h {m}m" if m else f"{h}h"


def _bar(pct: float, width: int = 20) -> str:
    """ASCII progress bar: [████████░░░░░░░░░░░░] 40%."""
    filled = int(pct / 100.0 * width)
    filled = max(0, min(width, filled))
    empty = width - filled
    return f"[{'█' * filled}{'░' * empty}]"


def _format_reset_datetime(ts: float, *, weekly: bool) -> str:
    dt = datetime.fromtimestamp(ts).astimezone()
    time_label = dt.strftime("%I:%M%p").lstrip("0") or dt.strftime("%I:%M%p")
    base = f"{dt.strftime('%b')} {dt.day} {time_label}"
    if weekly:
        return f"{dt.strftime('%a')} {base}"
    return base


def _bucket_line(label: str, bucket: RateLimitBucket, label_width: int = 14) -> str:
    """Format one generic bucket as a single line."""
    if bucket.limit <= 0:
        return f"  {label:<{label_width}}  (no data)"

    pct = bucket.usage_pct
    used = _fmt_count(bucket.used)
    limit = _fmt_count(bucket.limit)
    remaining = _fmt_count(bucket.remaining)
    reset = _fmt_seconds(bucket.remaining_seconds_now)

    bar = _bar(pct)
    return f"  {label:<{label_width}} {bar} {pct:5.1f}%  {used}/{limit} used  ({remaining} left, resets in {reset})"


def _codex_line(window: CodexQuotaWindow, *, weekly: bool, label_width: int = 14) -> str:
    pct = window.used_percent
    reset_at = _format_reset_datetime(window.reset_at_timestamp, weekly=weekly)
    bar = _bar(pct)
    return f"  {window.label:<{label_width}} {bar} {pct:5.1f}%  used  (resets {reset_at})"


def build_status_bar_rate_limit_parts(state: RateLimitState) -> list[StatusBarRateLimitPart]:
    """Return compact, absolute-reset quota parts for status bars.

    Today only Codex plan windows are surfaced in the live status bars.
    """
    if not state.has_codex_quota:
        return []

    parts: list[StatusBarRateLimitPart] = []
    if state.codex_primary is not None:
        parts.append(
            StatusBarRateLimitPart(
                label="5h",
                text=f"5h {state.codex_primary.used_percent:.0f}% {_format_reset_datetime(state.codex_primary.reset_at_timestamp, weekly=False)}",
                percent=state.codex_primary.used_percent,
            )
        )
    if state.codex_secondary is not None:
        parts.append(
            StatusBarRateLimitPart(
                label="wk",
                text=f"wk {state.codex_secondary.used_percent:.0f}% {_format_reset_datetime(state.codex_secondary.reset_at_timestamp, weekly=True)}",
                percent=state.codex_secondary.used_percent,
            )
        )
    return parts


def format_rate_limit_display(state: RateLimitState) -> str:
    """Format rate limit state for terminal/chat display."""
    if not state.has_data:
        return "No rate limit data yet — make an API request first."

    age = state.age_seconds
    if age < 5:
        freshness = "just now"
    elif age < 60:
        freshness = f"{int(age)}s ago"
    else:
        freshness = f"{_fmt_seconds(age)} ago"

    provider_label = state.provider.title() if state.provider else "Provider"

    if state.has_codex_quota:
        lines = [f"{provider_label} Quota (captured {freshness}):", ""]
        if state.codex_primary is not None:
            lines.append(_codex_line(state.codex_primary, weekly=False))
        if state.codex_secondary is not None:
            lines.append(_codex_line(state.codex_secondary, weekly=True))
        warnings = []
        for label, window in (("5h", state.codex_primary), ("weekly", state.codex_secondary)):
            if window is not None and window.used_percent >= 80:
                warnings.append(
                    f"  ⚠ {label} quota at {window.used_percent:.0f}% — resets in {_fmt_seconds(window.remaining_seconds_now)}"
                )
        if warnings:
            lines.append("")
            lines.extend(warnings)
        return "\n".join(lines)

    lines = [
        f"{provider_label} Rate Limits (captured {freshness}):",
        "",
        _bucket_line("Requests/min", state.requests_min),
        _bucket_line("Requests/hr", state.requests_hour),
        "",
        _bucket_line("Tokens/min", state.tokens_min),
        _bucket_line("Tokens/hr", state.tokens_hour),
    ]

    warnings = []
    for label, bucket in [
        ("requests/min", state.requests_min),
        ("requests/hr", state.requests_hour),
        ("tokens/min", state.tokens_min),
        ("tokens/hr", state.tokens_hour),
    ]:
        if bucket.limit > 0 and bucket.usage_pct >= 80:
            reset = _fmt_seconds(bucket.remaining_seconds_now)
            warnings.append(f"  ⚠ {label} at {bucket.usage_pct:.0f}% — resets in {reset}")

    if warnings:
        lines.append("")
        lines.extend(warnings)

    return "\n".join(lines)


def format_rate_limit_compact(state: RateLimitState) -> str:
    """One-line compact summary for status bars / gateway messages."""
    if not state.has_data:
        return "No rate limit data."

    if state.has_codex_quota:
        parts = [part.text for part in build_status_bar_rate_limit_parts(state)]
        return " | ".join(parts) if parts else "No rate limit data."

    rm = state.requests_min
    tm = state.tokens_min
    rh = state.requests_hour
    th = state.tokens_hour

    parts = []
    if rm.limit > 0:
        parts.append(f"RPM: {rm.remaining}/{rm.limit}")
    if rh.limit > 0:
        parts.append(f"RPH: {_fmt_count(rh.remaining)}/{_fmt_count(rh.limit)} (resets {_fmt_seconds(rh.remaining_seconds_now)})")
    if tm.limit > 0:
        parts.append(f"TPM: {_fmt_count(tm.remaining)}/{_fmt_count(tm.limit)}")
    if th.limit > 0:
        parts.append(f"TPH: {_fmt_count(th.remaining)}/{_fmt_count(th.limit)} (resets {_fmt_seconds(th.remaining_seconds_now)})")

    return " | ".join(parts)
