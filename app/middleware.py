"""HTTP 中间件：request_id 贯穿 + 访问日志 + 限流。

顺序（add_middleware 后进先出）：RequestContext 在外层，限流在内层，
这样被限流的请求同样带 request_id、同样有访问日志。
"""

from __future__ import annotations

import hashlib
import math
import time
import uuid

import structlog
from fastapi import Request
from fastapi.responses import JSONResponse
from limits import RateLimitItemPerMinute
from limits.storage import MemoryStorage
from limits.strategies import MovingWindowRateLimiter
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.responses import Response

from app.config import Settings
from app.errors import RateLimited, error_body

log = structlog.get_logger("app.access")

REQUEST_ID_HEADER = "X-Request-ID"
_SKIP_LOG_PATHS = frozenset({"/healthz", "/metrics"})

# 不信任外部传入的超长串，避免污染日志
_MAX_REQUEST_ID_LEN = 64


class RequestContextMiddleware(BaseHTTPMiddleware):
    """生成/透传 request_id，并记录一条结构化的访问日志。"""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming if 0 < len(incoming) <= _MAX_REQUEST_ID_LEN else uuid.uuid4().hex[:16]
        request.state.request_id = request_id
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(
            request_id=request_id, method=request.method, path=request.url.path
        )

        started = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception:
            # 未捕获异常也要留一条带耗时的记录，否则日志里只有 handler 那一条
            log.exception(
                "request_failed", duration_ms=round((time.perf_counter() - started) * 1000, 2)
            )
            raise
        finally:
            structlog.contextvars.clear_contextvars()

        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        response.headers[REQUEST_ID_HEADER] = request_id
        # 排查耗时用 Server-Timing，浏览器 DevTools 可直接看到
        response.headers["Server-Timing"] = f"app;dur={duration_ms}"

        if request.url.path not in _SKIP_LOG_PATHS:
            log.info(
                "request_finished",
                status=response.status_code,
                duration_ms=duration_ms,
            )
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    """单机滑动窗口限流，窗口与过期清理交给 `limits`。

    计划书明确不做分布式队列；多实例上线时把 ``MemoryStorage`` 换成
    RedisStorage 即可，接口形状不变（统一错误体 + Retry-After + 不泄露凭证）。
    """

    def __init__(self, app, settings: Settings) -> None:  # noqa: ANN001
        super().__init__(app)
        self.settings = settings
        self._storage = MemoryStorage()
        self._limiter = MovingWindowRateLimiter(self._storage)

    def _key(self, request: Request) -> str:
        # 有凭证按凭证算，否则按来源 IP；避免同一 NAT 下互相拖累。
        # 只存凭证的摘要，绝不把原始 token（哪怕是后缀）写进限流键和日志。
        authorization = request.headers.get("Authorization", "").strip()
        api_key = request.headers.get("X-API-Key", "").strip()
        token = ""
        if authorization:
            scheme, _, value = authorization.partition(" ")
            token = value.strip() if scheme.lower() == "bearer" and value.strip() else authorization
        elif api_key:
            token = api_key
        if token:
            digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:16]
            return f"token:{digest}"
        return f"ip:{request.client.host if request.client else 'unknown'}"

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if not self.settings.rate_limit_enabled:
            return await call_next(request)

        limit = self.settings.rate_limit_per_minute
        item = RateLimitItemPerMinute(limit)
        key = self._key(request)
        if not self._limiter.hit(item, key):
            stats = self._limiter.get_window_stats(item, key)
            retry_after = max(1, math.ceil(stats.reset_time - time.time()))
            log.warning("rate_limited", key=key, limit=limit)
            exc = RateLimited(detail={"limit_per_minute": limit, "retry_after": retry_after})
            return JSONResponse(
                status_code=exc.status_code,
                content=error_body(
                    code=exc.code,
                    message=exc.message,
                    detail=exc.detail,
                    request_id=getattr(request.state, "request_id", None),
                ),
                headers={
                    "Retry-After": str(retry_after),
                    REQUEST_ID_HEADER: getattr(request.state, "request_id", ""),
                },
            )
        return await call_next(request)
