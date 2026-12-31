"""执行器失败原因落库与外部资源关闭测试。"""

from __future__ import annotations

import pytest

from app.config import Settings
from app.models import Task, TaskStatus
from app.runner import TaskRunner
from app.store import Database
from tests.conftest import make_task
from tests.test_runner import FakeGraph, make_result


def _task(db: Database) -> str:
    with db.session() as session:
        task = make_task()
        session.add(task)
        session.flush()
        return task.id


@pytest.mark.asyncio
async def test_failed_result_persists_error_in_blocked_reason(db: Database) -> None:
    graph = FakeGraph(make_result("failed", drafts=[], error="模型调用失败：timeout"))
    runner = TaskRunner(
        database=db,
        graph=graph,
        settings=Settings(_env_file=None, env="test", runner_workers=0),
    )
    task_id = _task(db)

    outcome = await runner.run_task(task_id)

    assert outcome.status == TaskStatus.FAILED.value
    with db.session() as session:
        task = session.get(Task, task_id)
        assert task is not None
        assert task.blocked_reason == "模型调用失败：timeout"


@pytest.mark.asyncio
async def test_failed_result_without_error_gets_readable_default_reason(db: Database) -> None:
    graph = FakeGraph(make_result("failed", drafts=[], error=""))
    runner = TaskRunner(
        database=db,
        graph=graph,
        settings=Settings(_env_file=None, env="test", runner_workers=0),
    )
    task_id = _task(db)

    await runner.run_task(task_id)

    with db.session() as session:
        task = session.get(Task, task_id)
        assert task is not None
        assert task.blocked_reason == "抽取失败：未得到任何有效字段"


@pytest.mark.asyncio
async def test_stop_closes_injected_resources_once_even_if_close_fails(db: Database) -> None:
    calls: list[str] = []

    def close_resource() -> None:
        calls.append("closed")
        raise RuntimeError("close failed")

    graph = FakeGraph(make_result())
    runner = TaskRunner(
        database=db,
        graph=graph,
        settings=Settings(_env_file=None, env="test", runner_workers=0),
        on_stop=close_resource,
    )
    await runner.start()
    await runner.stop()
    await runner.stop()

    assert calls == ["closed"]
