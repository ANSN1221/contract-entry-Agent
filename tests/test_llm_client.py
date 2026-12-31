"""LLM 客户端响应健壮性测试：用 httpx.MockTransport，不联网。"""

from __future__ import annotations

import json

import httpx
import pytest

from app.config import Settings
from app.llm import LlmClient, LlmError, parse_json_object


def _client(handler) -> LlmClient:
    settings = Settings(
        _env_file=None,
        env="test",
        deepseek_api_key="sk-test",
        deepseek_base_url="http://llm.test",
        llm_max_retries=1,
        llm_retry_base_delay=0,
    )
    return LlmClient(settings, transport=httpx.MockTransport(handler))


def test_non_json_200_response_raises_llm_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<html>gateway page</html>")

    with _client(handler) as client, pytest.raises(LlmError) as exc:
        client.chat([{"role": "user", "content": "hi"}])
    assert "JSON" in str(exc.value)
    assert exc.value.retryable is True


@pytest.mark.parametrize(
    "payload",
    [
        [],
        {},
        {"choices": []},
        {"choices": [None]},
        {"choices": [{"message": {"content": [{"type": "text", "text": "hi"}]}}]},
    ],
)
def test_malformed_response_shapes_are_wrapped_as_llm_error(payload):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    with _client(handler) as client, pytest.raises(LlmError):
        client.chat([{"role": "user", "content": "hi"}])


def test_bad_usage_types_do_not_crash_and_tokens_sanitize():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "model": 123,
                "choices": [{"message": {"content": "{}"}}],
                "usage": {
                    "prompt_tokens": "15",
                    "completion_tokens": True,
                },
            },
        )

    with _client(handler) as client:
        result = client.chat([{"role": "user", "content": "hi"}], json_mode=True)
    assert result.content == "{}"
    assert result.model == "deepseek-chat"
    assert result.prompt_tokens == 15
    assert result.completion_tokens == 0


def test_non_finite_usage_is_zero():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            content=json.dumps(
                {
                    "choices": [{"message": {"content": "ok"}}],
                    "usage": {"prompt_tokens": float("nan"), "completion_tokens": -3},
                }
            ).encode("utf-8"),
            headers={"content-type": "application/json"},
        )

    with _client(handler) as client:
        result = client.chat([{"role": "user", "content": "hi"}])
    assert result.prompt_tokens == 0
    assert result.completion_tokens == 0


def test_parse_json_object_handles_uppercase_json_fence_and_bad_content():
    assert parse_json_object('```JSON\n{"a": 1}\n```') == {"a": 1}
    with pytest.raises(LlmError):
        parse_json_object(None)  # type: ignore[arg-type]
