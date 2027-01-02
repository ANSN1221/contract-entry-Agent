"""系统探针路由：部署平台与 README 验收都靠这两个端点。"""

from __future__ import annotations

import structlog
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from sqlalchemy import text

from app.observability import collect, prometheus_text
from app.store import get_database

router = APIRouter(tags=["system"])
log = structlog.get_logger("app.health")


@router.get("/healthz", summary="存活探针")
async def healthz(request: Request) -> dict[str, object]:
    settings = request.app.state.settings
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.version,
        "env": settings.env,
    }


@router.get("/readyz", summary="就绪探针")
async def readyz(request: Request) -> JSONResponse:
    """就绪 = 进程存活且数据库可连通；数据库不可用时返回 503，调度器应停止分发流量。"""
    settings = request.app.state.settings
    try:
        with get_database().session() as session:
            session.exec(text("SELECT 1"))
    except Exception as exc:
        log.warning("readyz_db_failed", error_type=type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "checks": {"db": "error", "env": settings.env}},
        )
    return JSONResponse(
        content={"status": "ready", "checks": {"db": "ok", "env": settings.env}}
    )


@router.get(
    "/metrics",
    summary="Prometheus 指标",
    response_class=PlainTextResponse,
    responses={200: {"content": {"text/plain": {}}}},
)
async def metrics() -> str:
    """给监控抓。不做鉴权：与探针同理，抓不到指标的监控等于没有监控。"""
    with get_database().session() as session:
        return prometheus_text(collect(session))
