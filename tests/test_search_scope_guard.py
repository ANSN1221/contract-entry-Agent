"""search_clauses 工具 doc_ids 限定范围参数校验测试。"""

from __future__ import annotations

import pytest

from app.tools import ToolError, run_tool


def test_empty_doc_ids_list_is_rejected_instead_of_widening_scope() -> None:
    with pytest.raises(ToolError) as exc:
        run_tool("search_clauses", {"query": "合同总价", "doc_ids": []})
    assert exc.value.code == "INVALID_ARGS"


def test_blank_doc_id_item_is_rejected() -> None:
    with pytest.raises(ToolError) as exc:
        run_tool("search_clauses", {"query": "合同总价", "doc_ids": ["  "]})
    assert exc.value.code == "INVALID_ARGS"
