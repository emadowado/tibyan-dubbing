"""معاجم model providers (prompt §2.2, §15). Server-side only; the key never leaves this module and is never logged.

Environment (names only; values are set in the Render dashboard, never committed):
  MAAJEM_PROVIDER        openai_compatible | dify | none (default none). `mock` = dev/test only, refused when TIBYAN_ENV=production.
  MAAJEM_API_BASE_URL    e.g. https://api.openai.com/v1 (OpenAI-compatible) or https://api.dify.ai/v1 (Dify)
  MAAJEM_API_KEY         provider key (server-only)
  MAAJEM_MODEL           model id (OpenAI-compatible only; Dify picks the model in the app)
  MAAJEM_TIMEOUT_SECONDS first-token / request timeout (default 30)
  MAAJEM_MOCK_DELAY_MS   mock only: delay per token so streaming and «إيقاف» can be seen in dev (default 0)
"""
import asyncio
import json
import logging
import os
import re
from typing import AsyncIterator

import httpx

log = logging.getLogger("uvicorn.error")  # uvicorn's logger: the only one shown in Render logs


class ProviderError(Exception):
    """Provider unreachable, timed out, refused or returned nothing. Message holds no key material."""


class Provider:
    name = "base"

    def stream(self, messages: list[dict], ctx: dict) -> AsyncIterator[str]:
        raise NotImplementedError

    async def classify(self, messages: list[dict]) -> str | None:
        """One-word label for an ambiguous message, or None. Built on stream() so every adapter supports it."""
        out = ""
        async for tok in self.stream(messages, {"classify": True}):
            out += tok
            if len(out) > 40:
                break
        return out.strip().split()[0].lower() if out.strip() else None


def _timeout() -> float:
    try:
        return float(os.environ.get("MAAJEM_TIMEOUT_SECONDS", "30"))
    except ValueError:
        return 30.0


async def _sse_lines(resp: httpx.Response) -> AsyncIterator[dict]:
    async for line in resp.aiter_lines():
        if not line.startswith("data:"):
            continue
        data = line[5:].strip()
        if data == "[DONE]":
            return
        try:
            yield json.loads(data)
        except ValueError:
            continue


class OpenAICompatible(Provider):
    name = "openai_compatible"

    def __init__(self, base: str, key: str, model: str):
        self.base, self._key, self.model = base.rstrip("/"), key, model

    async def stream(self, messages, ctx):
        body = {"model": self.model, "messages": messages, "stream": True, "temperature": 0.1 if ctx.get("classify") else 0.2}
        try:
            async with httpx.AsyncClient(timeout=_timeout()) as c:
                async with c.stream("POST", f"{self.base}/chat/completions", json=body,
                                    headers={"Authorization": f"Bearer {self._key}"}) as r:
                    if r.status_code != 200:
                        raise ProviderError(f"http {r.status_code}")
                    async for ev in _sse_lines(r):
                        tok = ((ev.get("choices") or [{}])[0].get("delta") or {}).get("content")
                        if tok:
                            yield tok
        except httpx.HTTPError as e:
            raise ProviderError(type(e).__name__) from None


class Dify(Provider):
    """Dify chat app (streaming). Our system prompt + context travel in the query; Dify's own memory is not used
    (conversation_id ''), so memory stays server-side in our database."""
    name = "dify"

    def __init__(self, base: str, key: str):
        self.base, self._key = base.rstrip("/"), key

    async def stream(self, messages, ctx):
        flat = "\n\n".join(f"[{m['role']}]\n{m['content']}" for m in messages)
        body = {"inputs": {}, "query": flat, "response_mode": "streaming", "conversation_id": "", "user": "tibyan-maajem"}
        try:
            async with httpx.AsyncClient(timeout=_timeout()) as c:
                async with c.stream("POST", f"{self.base}/chat-messages", json=body,
                                    headers={"Authorization": f"Bearer {self._key}"}) as r:
                    if r.status_code != 200:
                        raise ProviderError(f"http {r.status_code}")
                    async for ev in _sse_lines(r):
                        kind = ev.get("event")
                        if kind == "error":
                            raise ProviderError("dify error event")
                        if kind == "message_end":
                            return
                        if kind in ("message", "agent_message") and ev.get("answer"):
                            yield ev["answer"]
        except httpx.HTTPError as e:
            raise ProviderError(type(e).__name__) from None


class Mock(Provider):
    """DEV/TEST ONLY (MAAJEM_PROVIDER=mock; refused in production). Writes no knowledge of its own: it quotes the first
    retrieved segment verbatim with its [S<id>] marker, or the first sentences of a supplied text."""
    name = "mock"

    async def stream(self, messages, ctx):
        if ctx.get("classify"):
            return
        lang = ctx.get("lang", "ar")
        if ctx.get("supplied_text"):
            sentences = re.split(r"(?<=[.!؟?])\s+", ctx["supplied_text"].strip())
            out = " ".join(sentences[:2])
        elif ctx.get("hits"):
            h = ctx["hits"][0]
            out = (f"According to the lesson «{h.lecture_title}», the sheikh said: «{h.text}» [S{h.id}]" if lang != "ar"
                   else f"ذكر الشيخ في درس «{h.lecture_title}»: «{h.text}» [S{h.id}]")
        else:
            out = ""
        delay = int(os.environ.get("MAAJEM_MOCK_DELAY_MS", "0") or 0) / 1000
        for tok in re.findall(r"\S+\s*", out):
            if delay:
                await asyncio.sleep(delay)
            yield tok


def get_provider() -> Provider | None:
    """The configured provider, or None (→ HTTP 503 for every turn that needs one). Read per request."""
    kind = os.environ.get("MAAJEM_PROVIDER", "none").strip().lower()
    base = os.environ.get("MAAJEM_API_BASE_URL", "").strip()
    key = os.environ.get("MAAJEM_API_KEY", "").strip()
    if kind == "mock":
        if os.environ.get("TIBYAN_ENV", "").lower() == "production":
            log.warning("maajem: MAAJEM_PROVIDER=mock is refused in production; provider configured: no")
            return None
        return Mock()
    model = os.environ.get("MAAJEM_MODEL", "").strip()  # a stray space pasted into Render gives the provider's 404
    if kind in ("openai_compatible", "openai") and base and key and model:
        return OpenAICompatible(base, key, model)
    if kind == "dify" and base and key:
        return Dify(base, key)
    return None


def log_status() -> None:
    p = get_provider()
    log.info("maajem provider configured: %s", "yes" if p else "no")  # never the key, nor any part of it
