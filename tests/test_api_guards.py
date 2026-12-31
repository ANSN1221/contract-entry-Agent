"""任务 API 边界防护：文档 ID 校验、确认 token 脱敏、重复字段与入队守卫。"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.models import TaskField, TaskStatus
from app.store import Database
from tests.conftest import make_task


def _payload(**overrides) -> dict:
    data = {
        "original_filename": "合同.pdf",
        "file_sha256": "a" * 64,
        "file_path": "uploads/合同.pdf",
    }
    data.update(overrides)
    return data


def _seed_await_confirm(db: Database) -> tuple[str, str]:
    token = "tok-" + "b" * 20
    with db.session() as session:
        task = make_task(
            status=TaskStatus.AWAIT_CONFIRM.value,
            confirm_token=token,
        )
        session.add(task)
        session.flush()
        task_id = task.id
        session.add(
            TaskField(task_id=task_id, field_key="deposit_ratio", value="3", confidence=0.4)
        )
    return task_id, token


def test_create_task_validates_doc_id_pattern(api_client: TestClient) -> None:
    bad = api_client.post("/api/v1/tasks", json=_payload(doc_id="../DOC001"))
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "VALIDATION_ERROR"

    ok = api_client.post("/api/v1/tasks", json=_payload(doc_id="DOC012"))
    assert ok.status_code == 201
    assert ok.json()["doc_id"] == "DOC012"


def test_task_detail_hides_confirm_token_after_confirmation(
    api_client: TestClient, file_db: Database
) -> None:
    task_id, token = _seed_await_confirm(file_db)
    before = api_client.get(f"/api/v1/tasks/{task_id}").json()
    assert before["confirm_token"] == token

    confirmed = api_client.post(f"/api/v1/tasks/{task_id}/confirm", json={"confirm_token": token})
    assert confirmed.status_code == 200

    after = api_client.get(f"/api/v1/tasks/{task_id}").json()
    assert after["confirm_token"] is None


def test_task_detail_hides_confirm_token_for_non_confirming_tasks(
    api_client: TestClient, file_db: Database
) -> None:
    token = "tok-" + "c" * 20
    with file_db.session() as session:
        task = make_task(status=TaskStatus.FAILED.value, confirm_token=token)
        session.add(task)
        session.flush()
        task_id = task.id

    detail = api_client.get(f"/api/v1/tasks/{task_id}").json()
    assert detail["confirm_token"] is None


def test_confirm_rejects_duplicate_field_keys_without_side_effects(
    api_client: TestClient, file_db: Database
) -> None:
    task_id, token = _seed_await_confirm(file_db)

    resp = api_client.post(
        f"/api/v1/tasks/{task_id}/confirm",
        json={
            "confirm_token": token,
            "fields": [
                {"field_key": "deposit_ratio", "value": "5"},
                {"field_key": "deposit_ratio", "value": "6"},
            ],
        },
    )

    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "VALIDATION_ERROR"
    detail = api_client.get(f"/api/v1/tasks/{task_id}").json()
    assert detail["status"] == TaskStatus.AWAIT_CONFIRM.value
    assert detail["confirm_token"] == token
    fields = {item["field_key"]: item for item in detail["fields"]}
    assert fields["deposit_ratio"]["value"] == "3"


def test_run_queued_rejects_terminal_and_running_tasks(
    api_client: TestClient, file_db: Database
) -> None:
    with file_db.session() as session:
        done_task = make_task(status=TaskStatus.DONE.value)
        running_task = make_task(status=TaskStatus.RUNNING.value)
        session.add(done_task)
        session.add(running_task)
        session.flush()
        done_id, running_id = done_task.id, running_task.id

    done = api_client.post(f"/api/v1/tasks/{done_id}/run?wait=false")
    assert done.status_code == 409
    assert done.json()["error"]["code"] == "TASK_TERMINAL"

    running = api_client.post(f"/api/v1/tasks/{running_id}/run?wait=false")
    assert running.status_code == 409
    assert running.json()["error"]["code"] == "ALREADY_RUNNING"
