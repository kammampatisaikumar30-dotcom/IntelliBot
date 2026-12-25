import json
import os
import re

import requests


class ProviderError(Exception):
    pass


def stream(messages):
    provider = os.getenv("AI_PROVIDER", "gemini")
    gemini = provider == "gemini"
    key = os.getenv("GEMINI_API_KEY" if gemini else "OPENAI_API_KEY")
    if not key:
        raise ProviderError(
            "AI unavailable. Configure the API key on the server and restart."
        )
    model = os.getenv("AI_MODEL", "gemini-2.5-flash" if gemini else "gpt-4o-mini")
    if not re.fullmatch(r"[\w./:-]+", model):
        raise ProviderError("Invalid model configuration.")
    if gemini:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse"
        headers = {"x-goog-api-key": key}
        payload = {
            "systemInstruction": {"parts": [{"text": messages[0]["content"]}]},
            "contents": [
                {
                    "role": "model" if m["role"] == "assistant" else "user",
                    "parts": [{"text": m["content"]}],
                }
                for m in messages[1:]
            ],
            "generationConfig": {"maxOutputTokens": 4096},
        }
    elif provider == "openai":
        url = (
            os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
            + "/chat/completions"
        )
        if not url.startswith("https://"):
            raise ProviderError("Configure HTTPS for the AI endpoint.")
        headers = {"Authorization": "Bearer " + key}
        payload = {
            "model": model,
            "messages": messages,
            "stream": True,
            "max_tokens": 4096,
        }
    else:
        raise ProviderError("Unknown provider.")
    try:
        with requests.post(
            url,
            json=payload,
            headers=headers,
            timeout=(8, 90),
            stream=True,
            allow_redirects=False,
        ) as response:
            if response.status_code != 200:
                raise ProviderError(
                    f"AI provider returned HTTP {response.status_code}. Check credentials, model and quota."
                )
            for line in response.iter_lines(chunk_size=1):
                if not line.startswith(b"data:"):
                    continue
                data = line[5:].strip()
                if data == b"[DONE]":
                    return
                item = json.loads(data)
                if gemini:
                    candidate = item["candidates"][0]
                    for p in candidate.get("content", {}).get("parts", []):
                        if p.get("text") and not p.get("thought"):
                            yield p["text"]
                    if candidate.get("finishReason") == "STOP":
                        return
                else:
                    choice = item["choices"][0]
                    if choice["delta"].get("content"):
                        yield choice["delta"]["content"]
                    if choice.get("finish_reason") == "stop":
                        return
    except (
        requests.RequestException,
        ValueError,
        KeyError,
        IndexError,
        TypeError,
        AttributeError,
    ):
        raise ProviderError("Could not read the AI response. Please retry.") from None
    raise ProviderError("AI response interrupted or truncated. Try a shorter question.")
