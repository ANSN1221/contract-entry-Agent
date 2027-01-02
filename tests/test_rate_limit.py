"""限流中间件加固测试：凭证不进限流键/日志，滑动窗口由 limits 维护。"""

from __future__ import annotations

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


def test_rate_limit_by_token_returns_429_without_leaking_token_to_client() -> None:
    headers = {"Authorization": "Bearer super-secret-token-123456"}
    with make_client(env="dev", rate_limit_per_minute=1) as client:
        assert client.get("/healthz", headers=headers).status_code == 200
        resp = client.get("/healthz", headers=headers)
        assert resp.status_code == 429
        assert "super-secret-token-123456" not in resp.text
        assert resp.headers["Retry-After"].isdigit()
        assert int(resp.headers["Retry-After"]) >= 1
        assert resp.json()["error"]["code"] == "TOO_MANY_REQUESTS"


def test_rate_limit_isolates_tokens_and_ips() -> None:
    with make_client(env="dev", rate_limit_per_minute=1) as client:
        first = {"Authorization": "Bearer token-one"}
        second = {"Authorization": "Bearer token-two"}
        assert client.get("/healthz", headers=first).status_code == 200
        assert client.get("/healthz", headers=first).status_code == 429
        # 另一个凭证不受牵连
        assert client.get("/healthz", headers=second).status_code == 200
        # X-API-Key 与 Authorization 走同一套凭证限流键
        api_key = {"X-API-Key": "token-one"}
        assert client.get("/healthz", headers=api_key).status_code == 429
