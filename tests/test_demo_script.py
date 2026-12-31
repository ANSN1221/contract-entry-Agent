"""演示启动器纯逻辑：兼容项目一目录名与 --fresh 清理 checkpoint。"""

from __future__ import annotations

from pathlib import Path

from scripts import demo


def test_find_rag_index_accepts_actual_upstream_dir_name(tmp_path: Path) -> None:
    processed = tmp_path / "Contract_qa_RAG" / "data" / "processed"
    processed.mkdir(parents=True)
    index = processed / "bm25.json.gz"
    index.write_bytes(b"x")

    assert demo.find_rag_index(tmp_path) == index


def test_find_rag_index_accepts_legacy_hyphen_name(tmp_path: Path) -> None:
    processed = tmp_path / "Contract-qa-RAG" / "data" / "processed"
    processed.mkdir(parents=True)
    index = processed / "bm25.json.gz"
    index.write_bytes(b"x")

    assert demo.find_rag_index(tmp_path) == index


def test_find_rag_index_returns_none_when_missing(tmp_path: Path) -> None:
    assert demo.find_rag_index(tmp_path) is None


def test_reset_checkpoints_removes_db_and_sidecars(tmp_path: Path) -> None:
    db = tmp_path / "checkpoints.db"
    sidecars = [tmp_path / "checkpoints.db-wal", tmp_path / "checkpoints.db-shm"]
    for file in (db, *sidecars):
        file.write_text("x", encoding="utf-8")
    unrelated = tmp_path / "keep.db"
    unrelated.write_text("keep", encoding="utf-8")

    demo.reset_checkpoints(str(db))

    assert not db.exists()
    assert all(not file.exists() for file in sidecars)
    assert unrelated.read_text(encoding="utf-8") == "keep"


def test_reset_checkpoints_ignores_missing_file(tmp_path: Path) -> None:
    demo.reset_checkpoints(str(tmp_path / "nothing.db"))
