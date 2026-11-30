"""Optional LLM extraction.

If LLM_API_KEY and LLM_API_URL are set in the environment, extraction is
attempted through an OpenAI-compatible chat-completions endpoint. Any
failure (no key, network error, bad JSON) falls back to the local
deterministic engine — the core workflow never depends on an external AI.

Keys are never sent to the frontend.
"""
import json
import os
import urllib.request

SYSTEM_PROMPT = (
    "You extract structured service-job information from a spoken transcript "
    "in Hinglish/Hindi/Marathi. Reply with ONLY a JSON object matching this "
    "schema, no other text:\n"
    '{"customer": {"name": "", "phone": ""}, '
    '"service": {"category": "", "reported_problem": "", "work_performed": []}, '
    '"materials": [{"name": "", "quantity": null, "unit": "", "price": null}], '
    '"charges": {"labour": null, "additional": null, "subtotal": null, "total": null}, '
    '"payment": {"status": "unknown", "method": "unknown", "amount_received": null}, '
    '"warranty": {"duration": null, "unit": null, "terms": ""}, '
    '"extraction": {"missing_fields": [], "uncertain_fields": [], "needs_review": true}}\n'
    "Rules: extract ONLY what the transcript supports. Never invent a price. "
    "Never assume payment received or a warranty. Distinguish missing from zero. "
    "Compute totals from line items."
)


def extract_with_llm(transcript: str, existing: dict = None):
    """Return parsed extraction dict, or None if LLM is unavailable/fails."""
    api_key = os.environ.get("LLM_API_KEY", "").strip()
    api_url = os.environ.get("LLM_API_URL", "").strip()
    if not api_key or not api_url:
        return None
    model = os.environ.get("LLM_MODEL", "gpt-4o-mini")
    payload = json.dumps({
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": transcript or ""},
        ],
        "temperature": 0,
    }).encode("utf-8")
    req = urllib.request.Request(
        api_url,
        data=payload,
        headers={"Content-Type": "application/json",
                 "Authorization": f"Bearer {api_key}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        content = data["choices"][0]["message"]["content"]
        # tolerate markdown fences
        content = content.strip()
        if content.startswith("```"):
            content = content.strip("`").strip()
            if content.lower().startswith("json"):
                content = content[4:].strip()
        parsed = json.loads(content)
        if not isinstance(parsed, dict) or "service" not in parsed:
            return None
        return parsed
    except Exception:
        return None
