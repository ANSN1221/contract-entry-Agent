"""任务 API：创建、幂等、查询、分页列表与状态迁移。"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from sqlmodel import Session

from app.errors import Conflict, NotFound, ServiceUnavailable
from app.models import Task, TaskStatus
from app.repository import repository
from app.schemas import (
    ConfirmIn,
    FieldOut,
    RunOut,
    TaskCreate,
    TaskDetail,
    TaskListOut,
    TaskOut,
    TransitionIn,
    TransitionOut,
)
from app.store import get_session

router = APIRouter(prefix="/tasks", tags=["tasks"])

SessionDep = Annotated[Session, Depends(get_session)]


@router.post("", status_code=status.HTTP_201_CREATED, response_model=TaskOut, summary="创建任务")
def create_task(
    payload: TaskCreate,
    session: SessionDep,
    response: Response,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=80)] = None,
) -> Task:
    task, created = repository.create(
        session, payload=payload.model_dump(), idempotency_key=idempotency_key
    )
    if not created:
        response.status_code = status.HTTP_200_OK
    return task


@router.get("", response_model=TaskListOut, summary="任务列表")
def list_tasks(
    session: SessionDep,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    status_filter: Annotated[TaskStatus | None, Query(alias="status")] = None,
) -> TaskListOut:
    items, total = repository.list(session, offset=offset, limit=limit, status=status_filter)
    return TaskListOut(items=items, total=total, offset=offset, limit=limit)


@router.get("/{task_id}", response_model=TaskDetail, summary="任务详情（含审计时间线）")
def get_task(task_id: str, session: SessionDep) -> TaskDetail:
    task = repository.get(session, task_id)
    if task is None:
        raise NotFound("任务不存在", detail={"task_id": task_id})
    records = repository.list_transitions(session, task_id)
    fields = repository.list_fields(session, task_id)
    detail = task.model_dump()
    # 确认凭证只在「待确认且尚未使用」时下发；终态/失败详情不应继续泄露旧 token
    if task.status != TaskStatus.AWAIT_CONFIRM.value or task.confirm_token_used_at is not None:
        detail["confirm_token"] = None
    return TaskDetail(
        **detail,
        transitions=[TransitionOut.model_validate(record) for record in records],
        fields=[FieldOut.model_validate(field) for field in fields],
    )


@router.post("/{task_id}/transitions", response_model=TaskOut, summary="状态迁移")
def transition_task(
    task_id: str, payload: TransitionIn, session: SessionDep, request: Request
) -> Task:
    return repository.transition(
        session,
        task_id=task_id,
        target=payload.to_status,
        version=payload.version,
        reason=payload.reason,
        actor=payload.actor,
        request_id=getattr(request.state, "request_id", None),
    )


@router.post(
    "/{task_id}/run",
    response_model=RunOut,
    summary="执行任务（抽取 → 校验 → 待确认）",
    status_code=status.HTTP_202_ACCEPTED,
)
async def run_task(
    task_id: str,
    request: Request,
    response: Response,
    session: SessionDep,
    wait: Annotated[bool, Query(description="true 则同步等待结果，false 只入队")] = False,
    resume: Annotated[bool, Query(description="true 则从上次断点续跑")] = False,
) -> RunOut:
    task = repository.get(session, task_id)
    if task is None:
        raise NotFound("任务不存在", detail={"task_id": task_id})

    # 入队前先挡住终态/执行中的任务，避免 wait=false 返回 202 后 worker 才发现冲突
    if task.is_terminal:
        raise Conflict(
            code="TASK_TERMINAL",
            message=f"任务已处于终态（{task.status}），不能再执行",
            detail={"task_id": task_id, "status": task.status},
        )
    if task.status == TaskStatus.RUNNING.value and not resume:
        raise Conflict(
            code="ALREADY_RUNNING",
            message="任务正在执行中",
            detail={"task_id": task_id},
        )

    runner = getattr(request.app.state, "runner", None)
    if runner is None:  # 极端情况：未走 lifespan（例如裸调用 create_app）
        raise ServiceUnavailable("执行器未启动", detail={"hint": "应用需通过 lifespan 启动"})

    if not wait:
        await runner.submit(task_id)
        return RunOut(task_id=task_id, status="queued")

    outcome = await runner.run_task(task_id, resume=resume)
    response.status_code = status.HTTP_200_OK
    return RunOut(**outcome.as_dict())


@router.post("/{task_id}/confirm", response_model=TaskOut, summary="人工确认并写库")
def confirm_task(
    task_id: str,
    payload: ConfirmIn,
    session: SessionDep,
    request: Request,
) -> Task:
    principal = getattr(request.state, "principal", None)
    actor = f"human:{principal.subject}" if principal is not None else "human"

    return repository.confirm(
        session,
        task_id=task_id,
        confirm_token=payload.confirm_token,
        updates=[(item.field_key, item.value) for item in payload.fields],
        actor=actor,
        version=payload.version,
        request_id=getattr(request.state, "request_id", None),
    )
