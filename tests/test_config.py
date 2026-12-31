"""配置边界校验测试：非法数值在构造 Settings 时立即失败。"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.config import Settings


def _settings(**overrides) -> Settings:
    return Settings(_env_file=None, env="test", **overrides)


def test_default_settings_are_valid():
    settings = _settings()
    assert settings.llm_max_retries == 3
    assert settings.runner_workers == 2
    assert settings.rate_limit_per_minute == 120


def test_zero_worker_and_zero_rate_limit_are_allowed():
    settings = _settings(runner_workers=0, rate_limit_per_minute=0)
    assert settings.runner_workers == 0
    assert settings.rate_limit_enabled is False


@pytest.mark.parametrize(
    "field,value",
    [
        ("llm_timeout_seconds", 0),
        ("llm_timeout_seconds", -1),
        ("llm_max_retries", 0),
        ("llm_max_retries", 11),
        ("llm_retry_base_delay", -0.1),
        ("extract_confidence_threshold", -0.1),
        ("extract_confidence_threshold", 1.1),
        ("runner_workers", -1),
        ("runner_timeout_seconds", 0),
        ("max_attempts", 0),
        ("api_token_ttl_seconds", 0),
        ("rate_limit_per_minute", -1),
        ("deepseek_base_url", ""),
        ("siliconflow_base_url", ""),
    ],
)
def test_invalid_settings_are_rejected(field: str, value):
    with pytest.raises(ValidationError):
        _settings(**{field: value})


def test_boundary_values_are_accepted():
    settings = _settings(
        llm_timeout_seconds=0.1,
        llm_max_retries=1,
        llm_retry_base_delay=0,
        extract_confidence_threshold=0,
        runner_timeout_seconds=0.1,
        max_attempts=1,
        api_token_ttl_seconds=1,
    )
    assert settings.extract_confidence_threshold == 0
    assert settings.llm_retry_base_delay == 0
