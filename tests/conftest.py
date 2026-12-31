from __future__ import annotations

import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
import structlog
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.config import Settings
from app.main import create_app
from app.models import Task
from app.store import Database, reset_database, set_database


def pytest_configure(config: pytest.Config) -> None:
    """测试里不打业务日志，但 structlog 未配置时会回落到裸输出，这里一次性关掉。"""
    structlog.configure(processors=[], logger_factory=structlog.ReturnLoggerFactory())


@pytest.fixture()
def settings() -> Settings:
    # _env_file=None：测试不读本机 .env，否则开发者配了密钥就跑不过鉴权用例
    return Settings(_env_file=None, env="test", log_level="WARNING", rate_limit_per_minute=0)


@pytest.fixture()
def client() -> Iterator[TestClient]:
    """接口测试也走独立内存库，不能在仓库里生成 data/app.db 或依赖本地迁移状态。"""
    with make_client(env="test", log_level="WARNING", rate_limit_per_minute=0) as test_client:
        yield test_client


@pytest.fixture()
def db() -> Iterator[Database]:
    """内存库：每个用例一套干净表结构。"""
    database = Database("sqlite://")
    database.create_all()
    yield database
    database.dispose()


@pytest.fixture()
def file_db(tmp_path: Path) -> Iterator[Database]:
    """文件库：需要多个连接真并发时用（内存库共享单连接，看不出锁行为）。"""
    database = Database(f"sqlite:///{tmp_path / 'test.db'}")
    database.create_all()
    yield database
    database.dispose()


@pytest.fixture()
def api_client(file_db: Database, tmp_path: Path) -> Iterator[TestClient]:
    """HTTP 集成测试专用：把进程单例数据库换成临时文件库，请求走真实路由链。"""
    set_database(file_db)
    settings = Settings(
        _env_file=None,
        env="test",
        log_level="WARNING",
        rate_limit_per_minute=0,
        checkpoint_path=str(tmp_path / "checkpoints.db"),
    )
    try:
        with TestClient(create_app(settings)) as c:
            yield c
    finally:
        reset_database()


@pytest.fixture()
def session(db: Database) -> Iterator[Session]:
    with db.session() as s:
        yield s


def make_task(**overrides) -> Task:
    data = {
        "original_filename": "合同样例.pdf",
        "file_sha256": "a" * 64,
        "file_path": "uploads/sample.pdf",
    }
    data.update(overrides)
    return Task(**data)


@contextmanager
def make_client(**overrides) -> Iterator[TestClient]:
    """按需改配置造客户端（限流、鉴权这类要特定配置的用例用）。

    每次调用都换一套独立内存库与临时 checkpoint 文件，用完恢复进程单例，
    避免测试依赖或污染本地 data/ 目录。
    """
    database = Database("sqlite://")
    database.create_all()
    set_database(database)
    with tempfile.TemporaryDirectory() as tmp:
        base = {
            "env": "test",
            "log_level": "WARNING",
            "rate_limit_per_minute": 0,
            "database_url": "sqlite://",
            "checkpoint_path": str(Path(tmp) / "checkpoints.db"),
        }
        settings = Settings(_env_file=None, **{**base, **overrides})
        try:
            with TestClient(create_app(settings)) as test_client:
                yield test_client
        finally:
            reset_database()
