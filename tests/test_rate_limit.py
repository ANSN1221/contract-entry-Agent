"""限流中间件加固测试：凭证不进限流键/日志，过期窗口会被清理。"""

from __future__ import annotations

import time

from starlette.requests import Request

from app.config import Settings
from app.middleware import RateLimitMiddleware
from tests.conftest import make_client


def _middleware() -> RateLimitMiddleware:
    settings = Settings(_env_file=None, env="test", rate_limit_per_minute=0)

    async def dummy_app(scope, receive, send):  # pragma: no cover - 只测内部方法
        return None

    return RateLimitMiddleware(dummy_app, settings)


def _request(headers: dict[str, str], client: tuple[str, int] = ("1.2.3.4", 5000)) -> Request:
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/tasks",
            "headers": [(key.lower().encode(), value.encode()) for key, value in headers.items()],
            "client": client,
            "scheme": "http",
            "server": ("testserver", 80),
            "query_string": b"",
            "root_path": "",
            "http_version": "1.1",
        }
    )


def test_rate_limit_key_hashes_tokens_and_keeps_raw_value_out() -> None:
    middleware = _middleware()
    raw = "Bearer super-secret-token-123456"
    key = middleware._key(_request({"Authorization": raw}))

    assert key.startswith("token:")
    assert "super-secret-token-123456" not in key
    assert "123456" not in key
    assert key == middleware._key(_request({"Authorization": raw}))
    assert key != middleware._key(_request({"Authorization": "Bearer another-token-abcdef"}))

    api_key = middleware._key(_request({"X-API-Key": "static-secret-xyz"}))
    assert api_key.startswith("token:")
    assert "static-secret-xyz" not in api_key


def test_rate_limit_key_falls_back_to_client_ip() -> None:
    middleware = _middleware()
    key = middleware._key(_request({}, client=("203.0.113.9", 4321)))
    assert key == "ip:203.0.113.9"


def test_cleanup_drops_expired_and_empty_windows() -> None:
    middleware = _middleware()
    now = time.monotonic()
    middleware._hits["old"].append(now - 120.0)
    middleware._hits["fresh"].append(now - 5.0)
    _ = middleware._hits["empty"]  # defaultdict 访问后产生的空窗口
    middleware._last_cleanup = now - 61.0

    middleware._cleanup(now)

    assert "old" not in middleware._hits
    assert "empty" not in middleware._hits
    assert "fresh" in middleware._hits
    assert middleware._last_cleanup == now


def test_rate_limit_by_token_returns_429_without_leaking_token_to_client() -> None:
    headers = {"Authorization": "Bearer super-secret-token-123456"}
    with make_client(env="dev", rate_limit_per_minute=1) as client:
        assert client.get("/healthz", headers=headers).status_code == 200
        resp = client.get("/healthz", headers=headers)
        assert resp.status_code == 429
        assert "super-secret-token-123456" not in resp.text
        assert resp.headers["Retry-After"] >= "1"
