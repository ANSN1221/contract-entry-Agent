"""外部能力适配层：把第三方包关在边界里，业务代码只认本项目的类型。

这一层的意义是**依赖隔离**：contract_qa 的 Hit / ClauseRecord 属于项目一的内部
数据结构，直接让 tools / graph 依赖它，换版本就会连锁改动。
"""

from __future__ import annotations

import os
import threading
from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Any

from app.config import Settings, get_settings
from app.log import get_logger

log = get_logger("app.adapters.rag")

_INSTALL_HINT = (
    "contract-qa 未安装。先确认同级仓库存在："
    "`git clone https://github.com/ANSN1221/Contract-qa-RAG.git ../Contract-qa-RAG`，"
    "再执行 `uv sync --extra rag`。"
)


class RagUnavailable(RuntimeError):
    """检索能力不可用（未安装、索引未构建、配置缺失）。"""


@dataclass(frozen=True, slots=True)
class ClauseHit:
    """条款召回结果——本项目对外只暴露这一种形状。"""

    clause_id: str
    text: str
    citation_label: str
    page_start: int
    page_end: int
    score: float
    dense_rank: int | None = None
    bm25_rank: int | None = None
    rerank_score: float | None = None

    @property
    def preview(self) -> str:
        text = self.text.replace("\n", " ").strip()
        return text[:140] + ("…" if len(text) > 140 else "")


_retriever_lock = threading.Lock()
_retriever_cache: tuple[tuple[object, ...], Any] | None = None


def _qa_settings(settings: Settings):  # noqa: ANN202
    """把本项目的模型配置桥接成项目一的配置，避免用户重复填两套密钥。

    项目一读取 LLM_* / EMBEDDING_*；本项目按 README 只填 DEEPSEEK_* 与
    SILICONFLOW_*。检索只需要 Embedding 配置，缺这一层桥接时，即便按 README
    配置了 SILICONFLOW_API_KEY，首次检索仍会报「缺少 EMBEDDING_API_KEY」。
    项目一自己的 .env / 环境变量优先，未设置时才回落到本项目 Settings。
    """
    from contract_qa.config import get_settings as get_qa_settings

    qa = get_qa_settings()
    embedding_key = qa.embedding_api_key or settings.siliconflow_api_key
    embedding_base = qa.embedding_base_url or settings.siliconflow_base_url
    embedding_model = os.environ.get("EMBEDDING_MODEL") or qa.embedding_model
    if embedding_model == "BAAI/bge-m3" and settings.embedding_model != "BAAI/bge-m3":
        embedding_model = settings.embedding_model
    return replace(
        qa,
        embedding_api_key=embedding_key,
        embedding_base_url=embedding_base.rstrip("/"),
        embedding_model=embedding_model,
    )


def _retriever(settings: Settings | None = None):  # noqa: ANN202
    """返回与当前配置匹配的检索器；配置或索引路径变化时自动重建缓存。"""
    global _retriever_cache
    try:
        from contract_qa.retrieval import Retriever
    except ModuleNotFoundError as exc:  # 包没装
        raise RagUnavailable(_INSTALL_HINT) from exc
    entry_settings = settings or get_settings()
    qa = _qa_settings(entry_settings)
    key = (
        qa.embedding_api_key,
        qa.embedding_base_url,
        qa.embedding_model,
        qa.chroma_path,
        qa.processed_dir,
        qa.bm25_weight,
        qa.dense_weight,
        qa.rerank_enabled,
        qa.rerank_api_key,
        qa.rerank_base_url,
        qa.rerank_model,
    )
    with _retriever_lock:
        if _retriever_cache is not None and _retriever_cache[0] == key:
            return _retriever_cache[1]
        retriever = Retriever(qa)
        _retriever_cache = (key, retriever)
        return retriever


def get_clause(clause_id: str) -> ClauseHit | None:
    """按 ID 取条款原文。验证抽取结果时要拿原文比对，不能只靠搜索摘要。"""
    retriever = _retriever()
    records = getattr(retriever, "records", None) or {}
    record = records.get(clause_id)
    if record is None:
        return None
    return ClauseHit(
        clause_id=clause_id,
        text=record.text,
        citation_label=record.citation_label,
        page_start=record.page_start,
        page_end=record.page_end,
        score=1.0,
    )


def search_clauses(
    query: str,
    top_k: int = 8,
    *,
    candidates: int = 50,
    use_rerank: bool | None = None,
    doc_ids: Sequence[str] | None = None,
) -> list[ClauseHit]:
    """双路召回（BM25 + 向量，RRF 融合）后返回条款。

    `doc_ids` 把召回限定在指定文档内：一个任务只处理一份合同，
    不限定就会把别的合同条款混进来（多合同语料实测召回率会掉到个位数）。

    索引缺失 / 向量库未建的错误原样抛出：这是部署问题，不该在业务层被吞掉。
    """
    if not query.strip():
        raise ValueError("query 不能为空")

    retriever = _retriever()
    try:
        hits = retriever.search(
            query,
            top_k=top_k,
            candidates=candidates,
            use_rerank=use_rerank,
            doc_ids=doc_ids,
        )
    except FileNotFoundError as exc:
        raise RagUnavailable(f"{exc}（需先在 Contract-qa-RAG 里构建索引）") from exc

    if getattr(retriever, "index_warning", ""):
        log.warning("rag_index_inconsistent", detail=retriever.index_warning)
    if getattr(retriever, "rerank_error", ""):
        log.warning("rag_rerank_degraded", detail=retriever.rerank_error)

    return [
        ClauseHit(
            clause_id=hit.clause_id,
            text=hit.record.text,
            citation_label=hit.record.citation_label,
            page_start=hit.record.page_start,
            page_end=hit.record.page_end,
            score=hit.score,
            dense_rank=hit.dense_rank,
            bm25_rank=hit.bm25_rank,
            rerank_score=hit.rerank_score,
        )
        for hit in hits
    ]
