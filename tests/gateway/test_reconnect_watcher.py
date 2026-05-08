import asyncio

from gateway.config import Platform, PlatformConfig
from gateway.run import GatewayRunner


def test_reconnect_watcher_marks_platform_disconnected_after_max_attempts(monkeypatch):
    """A platform should not stay stuck as retrying after reconnect attempts are exhausted."""
    runner = GatewayRunner.__new__(GatewayRunner)
    runner._running = True
    runner._failed_platforms = {
        Platform.DISCORD: {
            "config": PlatformConfig(enabled=True, token="token"),
            "attempts": 20,
            "next_retry": 0,
        }
    }

    updates = []

    def record_update(platform, **kwargs):
        updates.append((platform, kwargs))

    sleep_calls = 0

    async def stop_after_status_loop(_seconds):
        nonlocal sleep_calls
        sleep_calls += 1
        # First call is the watcher's initial startup delay.  Stop only after
        # it has processed the exhausted platform and reaches the trailing
        # status loop.
        if sleep_calls > 1:
            runner._running = False

    monkeypatch.setattr(runner, "_update_platform_runtime_status", record_update)
    monkeypatch.setattr(asyncio, "sleep", stop_after_status_loop)

    asyncio.run(runner._platform_reconnect_watcher())

    assert Platform.DISCORD not in runner._failed_platforms
    assert updates == [
        (
            "discord",
            {
                "platform_state": "disconnected",
                "error_code": "reconnect_exhausted",
                "error_message": "failed to reconnect after 20 attempts",
            },
        )
    ]
