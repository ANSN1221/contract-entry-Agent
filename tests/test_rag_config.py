"""验证 Entry 的 DEEPSEEK/SILICONFLOW 配置能桥接给项目一检索配置。"""

from __future__ import annotations

import sys
import types
from dataclasses import dataclass
from pathlib import Path

from app.adapters.rag import _qa_settings
from app.config import Settings


@dataclass
class FakeQASettings:
    embedding_api_key: str = ""
    embedding_base_url: str = ""
    embedding_model: str = "BAAI/bge-m3"
    chroma_path: Path = Path("/tmp/chroma")
    processed_dir: Path = Path("/tmp/processed")


def _install_fake_qa(monkeypatch, qa: FakeQASettings) -> None:  # noqa: ANN001
    module = types.ModuleType("contract_qa.config")
    module.get_settings = lambda: qa  # type: ignore[attr-defined]
    package = types.ModuleType("contract_qa")
    package.config = module  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "contract_qa", package)
    monkeypatch.setitem(sys.modules, "contract_qa.config", module)


def test_bridges_entry_siliconflow_when_qa_env_empty(monkeypatch) -> None:  # noqa: ANN001
    _install_fake_qa(monkeypatch, FakeQASettings())
    monkeypatch.delenv("EMBEDDING_MODEL", raising=False)
    entry = Settings(
        _env_file=None,
        env="test",
        siliconflow_api_key="sk-entry",
        siliconflow_base_url="http://127.0.0.1:9099/v1/",
        embedding_model="custom-embed",
    )

    qa = _qa_settings(entry)

    assert qa.embedding_api_key == "sk-entry"
    assert qa.embedding_base_url == "http://127.0.0.1:9099/v1"
    assert qa.embedding_model == "custom-embed"


def test_qa_explicit_embedding_env_takes_precedence(monkeypatch) -> None:  # noqa: ANN001
    _install_fake_qa(
        monkeypatch,
        FakeQASettings(
            embedding_api_key="sk-qa",
            embedding_base_url="https://qa.example/v1",
            embedding_model="qa-model",
        ),
    )
    monkeypatch.delenv("EMBEDDING_MODEL", raising=False)
    entry = Settings(
        _env_file=None,
        env="test",
        siliconflow_api_key="sk-entry",
        siliconflow_base_url="http://127.0.0.1:9099/v1",
    )

    qa = _qa_settings(entry)

    assert qa.embedding_api_key == "sk-qa"
    assert qa.embedding_base_url == "https://qa.example/v1"
    assert qa.embedding_model == "qa-model"
