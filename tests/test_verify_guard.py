"""证据校验：数值边界、字符串布尔与配置注入回归测试。"""

from __future__ import annotations

from types import SimpleNamespace
from unittest import mock

from app.config import Settings
from app.tools import ToolContext
from app.tools.verify_extraction import (
    VerifyExtractionArgs,
    _as_bool,
    handle,
    llm_judge,
    rule_check,
)


def _clause(text: str = "履约保证金为合同总价的百分之十。") -> SimpleNamespace:
    return SimpleNamespace(
        text=text,
        citation_label="采购合同 · 第八条",
        page_start=2,
        page_end=2,
    )


def _args(value: str = "5") -> VerifyExtractionArgs:
    return VerifyExtractionArgs(
        field_key="deposit_ratio", value=value, clause_id="DOC001-C0008"
    )


def test_numeric_rule_check_requires_digit_boundaries():
    assert rule_check("5", "履约保证金为合同总价的5%。") is True
    assert rule_check("5", "履约保证金为合同总价的15%。") is False
    assert rule_check("5", "签订日期2024-05-01") is False
    assert rule_check("1280000", "合同总价为1,280,000元。") is True
    assert rule_check("1280000", "合同总价为12,800,000元。") is False
    assert rule_check("5.0", "履约保证金比例为15.0%") is False


def test_text_rule_check_keeps_substring_behavior():
    assert rule_check("甲方名称", "甲方名称为某某公司") is True
    assert rule_check("乙方", "甲方名称为某某公司") is False


def test_as_bool_handles_string_false():
    assert _as_bool("false", True) is False
    assert _as_bool("False", True) is False
    assert _as_bool("true", False) is True
    assert _as_bool("maybe", False) is False
    assert _as_bool(True) is True
    assert _as_bool(0, True) is False


def test_string_false_verdict_is_treated_as_unsupported():
    context = ToolContext(
        extras={
            "get_clause": lambda clause_id: _clause(),
            "judge": lambda field_key, value, clause_text: {
                "supported": "false",
                "reason": "原文写的是百分之十，不是 5",
            },
            "verify_with_llm": True,
        }
    )

    result = handle(_args("5"), context)

    assert result["supported"] is False
    assert result["status"] == "unsupported"
    assert result["method"] == "llm"


def test_context_settings_disable_llm_review_and_skip_judge():
    judge = mock.Mock()
    context = ToolContext(
        extras={
            "get_clause": lambda clause_id: _clause(),
            "judge": judge,
            "settings": Settings(_env_file=None, env="test", verify_with_llm=False),
        }
    )

    result = handle(_args("5"), context)

    assert result["status"] == "unverified"
    judge.assert_not_called()


def test_llm_judge_uses_injected_settings():
    settings = Settings(
        _env_file=None,
        env="test",
        deepseek_api_key="sk-test",
        deepseek_base_url="http://llm.test",
        deepseek_model="test-model",
    )
    fake_client = mock.MagicMock()
    fake_client.__enter__.return_value = fake_client
    fake_client.chat.return_value = SimpleNamespace(content='{"supported": true, "reason": "ok"}')
    with mock.patch("app.llm.LlmClient", return_value=fake_client) as cls:
        verdict = llm_judge(lambda *args: [], settings=settings)("party_a", "甲", "甲方")
    cls.assert_called_once_with(settings)
    assert verdict == {"supported": True, "reason": "ok"}
