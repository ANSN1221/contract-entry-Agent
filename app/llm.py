"""LLM 客户端：httpx 传输 + tenacity 重试 + json-repair 兜底 + token 记账。

HTTP 交给 httpx，退避与重试状态机交给 tenacity，模型偶尔吐出的半截 JSON
交给 json-repair；业务侧只保留超时、状态码分类和记账字段。

重试策略（都是可解释的）：

| 情况 | 处理 |
| --- | --- |
| 连接失败 / 读超时 | 重试，指数退避 |
| 429 限流 | 重试，优先读 `Retry-After` |
| 5xx | 重试 |
| 400 / 401 / 403 | 立刻失败，重试没有意义 |

`trust_env=False` 是刻意的：本机系统代理会把外网请求转成 502，
而模型接口是直连可用的。要代理时改这一个参数即可。
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

import httpx
import json_repair
from tenacity import RetryCallState, Retrying, retry_if_exception, stop_after_attempt

from app.config import Settings, get_settings
from app.log import get_logger

log = get_logger("app.llm")

RETRYABLE_STATUS = frozenset({408, 429, 500, 502, 503, 504})


class LlmError(Exception):
    """LLM 调用失败。`retryable` 供编排层决定要不要再来一次。"""

    def __init__(
        self,
        message: str,
        *,
        status: int | None = None,
        retryable: bool = False,
        detail: Any = None,
        retry_after: float | None = None,
    ) -> None:
        self.status = status
        self.retryable = retryable
        self.detail = detail
        self.retry_after = retry_after
        super().__init__(message)


@dataclass(slots=True)
class ChatResult:
    content: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    attempts: int = 1
    duration_ms: float = 0.0
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def total_tokens(self) -> int:
        return self.prompt_tokens + self.completion_tokens


def parse_json_object(content: str) -> dict[str, Any]:
    """从模型输出里取出 JSON 对象：先按严格 JSON 解析，失败交给 json-repair。

    json-repair 能处理代码围栏、尾逗号、单引号、前后废话等常见模型输出问题；
    修复结果不是对象时仍然报错，避免把一段普通文本误当成字段。
    """
    if not isinstance(content, str):
        raise LlmError(
            "模型输出不是字符串",
            retryable=True,
            detail={"content_type": type(content).__name__},
        )
    text = content.strip()
    try:
        value = json.loads(text)
        if isinstance(value, dict):
            return value
    except json.JSONDecodeError:
        pass

    try:
        repaired = json_repair.loads(text)
    except Exception:  # json-repair 自身极端输入异常也按解析失败处理
        repaired = None
    if isinstance(repaired, dict):
        return repaired

    raise LlmError("模型输出不是合法 JSON", retryable=True, detail={"preview": text[:200]})


def _extract_content(data: dict[str, Any]) -> str:
    """从 OpenAI 兼容响应中取出字符串 content，结构异常统一转 LlmError。"""
    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        raise LlmError("模型返回结构异常：缺少 choices", detail=str(data)[:200])
    first = choices[0]
    message = first.get("message") if isinstance(first, dict) else None
    if not isinstance(message, dict):
        raise LlmError("模型返回结构异常：缺少 message", detail=str(data)[:200])
    content = message.get("content")
    if content is None:
        return ""
    if not isinstance(content, str):
        raise LlmError(
            "模型返回 content 不是字符串",
            retryable=True,
            detail={"content_type": type(content).__name__},
        )
    return content


def _safe_token_count(value: Any) -> int:
    """兼容字符串/浮点/缺失的 usage 字段；负数、布尔与非有限值按 0 计。"""
    if value is None or isinstance(value, bool):
        return 0
    if isinstance(value, str):
        try:
            value = int(value.strip())
        except ValueError:
            return 0
    if isinstance(value, float):
        if not math.isfinite(value):
            return 0
        value = int(value)
    if isinstance(value, int):
        return max(value, 0)
    return 0


def _parse_retry_after(raw: str | None) -> float | None:
    """解析 Retry-After：支持秒数或 HTTP-date，解析失败返回 None。"""
    if not raw:
        return None
    text = raw.strip()
    try:
        return max(float(text), 0.0)
    except ValueError:
        pass
    try:
        moment = parsedate_to_datetime(text)
    except (TypeError, ValueError, OverflowError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return max((moment - datetime.now(UTC)).total_seconds(), 0.0)


class LlmClient:
    def __init__(
        self,
        settings: Settings | None = None,
        *,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self._client = httpx.Client(
            base_url=self.settings.deepseek_base_url,
            timeout=httpx.Timeout(self.settings.llm_timeout_seconds),
            trust_env=False,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> LlmClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    @property
    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.settings.deepseek_api_key}",
            "Content-Type": "application/json",
        }

    def chat(
        self,
        messages: list[dict[str, str]],
        *,
        json_mode: bool = False,
        temperature: float = 0.0,
        max_tokens: int = 1200,
    ) -> ChatResult:
        if not self.settings.deepseek_api_key:
            raise LlmError("未配置 DEEPSEEK_API_KEY", retryable=False)

        payload: dict[str, Any] = {
            "model": self.settings.deepseek_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}

        attempts = {"current": 1}

        def _mark_attempt(state: RetryCallState) -> None:
            attempts["current"] = state.attempt_number

        def _wait_delay(state: RetryCallState) -> float:
            exc = state.outcome.exception() if state.outcome else None
            attempt = max(1, state.attempt_number)
            delay = self.settings.llm_retry_base_delay * (2 ** (attempt - 1))
            retry_after = getattr(exc, "retry_after", None)
            if retry_after is not None:
                delay = max(delay, retry_after)
            return min(delay, 8.0)

        def _before_sleep(state: RetryCallState) -> None:
            exc = state.outcome.exception() if state.outcome else None
            delay = state.next_action.sleep if state.next_action else 0.0
            log.warning(
                "llm_retry",
                attempt=state.attempt_number,
                delay=round(delay, 2),
                error=str(exc),
            )

        retrying = Retrying(
            stop=stop_after_attempt(max(1, self.settings.llm_max_retries)),
            wait=_wait_delay,
            retry=retry_if_exception(
                lambda exc: isinstance(exc, LlmError) and exc.retryable
            ),
            before=_mark_attempt,
            before_sleep=_before_sleep,
            reraise=True,
            sleep=time.sleep,
        )
        try:
            result: ChatResult = retrying(self._chat_once, payload)
        except LlmError as exc:
            log.warning(
                "llm_retry_exhausted",
                attempt=attempts["current"],
                error=str(exc),
            )
            raise

        result.attempts = attempts["current"]
        log.info(
            "llm_call",
            model=result.model,
            attempt=result.attempts,
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
            duration_ms=result.duration_ms,
        )
        return result

    def _chat_once(self, payload: dict[str, Any]) -> ChatResult:
        started = time.perf_counter()
        try:
            response = self._client.post(
                "/chat/completions", headers=self._headers, json=payload
            )
        except httpx.HTTPError as exc:
            raise LlmError(
                f"调用模型失败：{type(exc).__name__}",
                retryable=True,
                detail=str(exc)[:200],
            ) from exc

        duration_ms = round((time.perf_counter() - started) * 1000, 2)

        if response.status_code in RETRYABLE_STATUS:
            raise LlmError(
                f"模型返回 {response.status_code}",
                status=response.status_code,
                retryable=True,
                detail=response.text[:200],
                retry_after=_parse_retry_after(response.headers.get("Retry-After")),
            )

        if response.status_code >= 400:
            raise LlmError(
                f"模型调用被拒绝：{response.status_code}",
                status=response.status_code,
                retryable=False,
                detail=response.text[:200],
            )

        try:
            data = response.json()
        except ValueError as exc:
            raise LlmError(
                "模型返回不是合法 JSON 响应",
                status=response.status_code,
                retryable=True,
                detail=response.text[:200],
            ) from exc
        if not isinstance(data, dict):
            raise LlmError("模型返回结构异常", detail=str(data)[:200])

        content = _extract_content(data)
        usage = data.get("usage")
        if not isinstance(usage, dict):
            usage = {}
        model = data.get("model")
        return ChatResult(
            content=content,
            model=model if isinstance(model, str) and model else self.settings.deepseek_model,
            prompt_tokens=_safe_token_count(usage.get("prompt_tokens")),
            completion_tokens=_safe_token_count(usage.get("completion_tokens")),
            duration_ms=duration_ms,
            raw=data,
        )
