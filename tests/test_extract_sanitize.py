"""抽取结果非有限数值 / 布尔置信度清洗测试。"""

from __future__ import annotations

import math

from app.extract import _clamp_confidence, _normalize_value, parse_fields


def test_clamp_confidence_rejects_non_finite_and_bool():
    assert _clamp_confidence(float("nan")) == 0.0
    assert _clamp_confidence(float("inf")) == 0.0
    assert _clamp_confidence(float("-inf")) == 0.0
    assert _clamp_confidence(True) == 0.0
    assert _clamp_confidence(False) == 0.0
    assert _clamp_confidence("0.85") == 0.85
    assert _clamp_confidence(2) == 1.0
    assert _clamp_confidence(-1) == 0.0
    assert _clamp_confidence("not-a-number") == 0.0


def test_normalize_value_drops_non_finite_floats():
    assert _normalize_value(float("nan")) is None
    assert _normalize_value(float("inf")) is None
    assert _normalize_value(float("-inf")) is None
    assert _normalize_value(True) == "是"
    assert _normalize_value(False) == "否"
    assert _normalize_value(5) == "5"
    assert _normalize_value(2.5) == "2.5"
    assert _normalize_value("  ") is None


def test_parse_fields_sanitizes_nan_confidence_and_value():
    payload = {
        "fields": [
            {
                "key": "total_amount",
                "value": float("nan"),
                "confidence": float("nan"),
                "clause_id": "DOC001-C0001",
                "quote": "合同总价",
            }
        ]
    }

    drafts, _ = parse_fields(
        payload,
        allowed_clause_ids={"DOC001-C0001"},
        threshold=0.7,
    )

    by_key = {draft.field_key: draft for draft in drafts}
    draft = by_key["total_amount"]
    assert draft.value is None
    assert draft.confidence == 0.0
    assert draft.needs_review is True
    assert math.isfinite(draft.confidence)
