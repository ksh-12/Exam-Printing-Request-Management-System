"""Optional vision-AI reader: bubble answers, handwritten text and student IDs.

Enabled when OMR_VISION_API_KEY (a Gemini API key) is set. The deterministic
marker pipeline stays the primary reader; this module is used

1. as a fallback for scans/photos that are not the standard sheet (no
   fiducial markers — e.g. a differently laid out printed sheet), and
2. to transcribe handwritten answers on write-in (identification /
   enumeration) items, which bubbles cannot capture.

The model is asked for strict JSON; anything unparseable is treated as "no
read" so a vision failure never breaks the deterministic pipeline.
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
from dataclasses import dataclass

import cv2
import httpx
import numpy as np

from . import layout

_MODEL = os.environ.get("OMR_VISION_MODEL", "gemini-3.5-flash-lite")
_FALLBACK_MODEL = os.environ.get("OMR_VISION_FALLBACK_MODEL", "gemini-3.5-flash")
_TIMEOUT = float(os.environ.get("OMR_VISION_TIMEOUT", "60"))
_ENDPOINT = (
    "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
)


def _endpoint(model: str) -> str:
    return _ENDPOINT.format(model=model)


def fallback_model() -> str | None:
    """Heavier model for a second pass when the fast one read nothing."""
    return _FALLBACK_MODEL if _FALLBACK_MODEL != _MODEL else None

_MIN_VISION_ANSWERS = 4


def enabled() -> bool:
    return bool(os.environ.get("OMR_VISION_API_KEY"))


def _jpeg(image: np.ndarray, max_side: int = 1400, quality: int = 82) -> bytes:
    h, w = image.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    if scale < 1.0:
        image = cv2.resize(image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return encoded.tobytes() if ok else b""


def _ask(image: np.ndarray, prompt: str, max_side: int = 1600, model: str | None = None) -> dict | None:
    """POST image+prompt to Gemini, return the parsed JSON object or None."""
    key = os.environ.get("OMR_VISION_API_KEY")
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(_jpeg(image, max_side)).decode("ascii")}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    # Retries cover transient failures — the free tier throws 503 "high
    # demand" spikes that take ~10-30s to clear, so back off generously.
    for attempt, backoff in enumerate((0, 5, 15)):
        if backoff:
            time.sleep(backoff)
        try:
            response = httpx.post(
                _endpoint(model or _MODEL), params={"key": key}, json=payload, timeout=_TIMEOUT
            )
            response.raise_for_status()
            text = response.json()["candidates"][0]["content"]["parts"][0]["text"]
            break
        except httpx.HTTPStatusError as e:
            print(f"[vision] {model or _MODEL} HTTP {e.response.status_code}: {e.response.text[:200]}", flush=True)
            if attempt == 2:
                return None
        except Exception as e:
            print(f"[vision] {model or _MODEL} {type(e).__name__}: {e}", flush=True)
            if attempt == 2:
                return None
    else:
        return None
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        print(f"[vision] {model or _MODEL} non-JSON reply: {text[:200]}", flush=True)
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def _describe_specs(specs: list[layout.QuestionSpec]) -> str:
    """Human description of the exam layout for the prompt."""
    lines = []
    start = 0
    while start < len(specs):
        spec = specs[start]
        end = start
        while end + 1 < len(specs) and specs[end + 1].choices == spec.choices and specs[end + 1].text == spec.text:
            end += 1
        span = f"items {spec.number}-{specs[end].number}" if end > start else f"item {spec.number}"
        if spec.text:
            lines.append(f"- {span}: write-in (handwritten text, no bubbles)")
        else:
            printed = [spec.labels.get(c, c) for c in spec.choices]
            lines.append(f"- {span}: bubble choices {', '.join(printed)}")
        start = end + 1
    return "\n".join(lines)


@dataclass
class VisionPage:
    answers: dict[int, "processor.AnswerResult"]  # noqa: F821
    student_id: str | None


def read_sheet(image: np.ndarray, specs: list[layout.QuestionSpec], model: str | None = None) -> VisionPage | None:
    """Read any printed answer-sheet layout (bubbles + handwriting + ID).

    Returns None when the model produced too little to trust — the caller then
    keeps the deterministic error path.
    """
    from .processor import AnswerResult  # late import: processor imports us

    prompt = (
        "This image is a scanned or photographed exam answer sheet. "
        "It may be rotated, skewed, blurry or photographed at an angle — read it anyway.\n"
        "IMPORTANT: only report items that are actually printed on THIS page — "
        "never guess an answer for an item you cannot see; omit it instead. "
        "BUT an item that IS printed and simply has no answer filled in MUST "
        "still be reported — as \"BLANK\" for bubble items and null for "
        "write-ins. Skipping a printed item entirely is wrong.\n"
        "Item layout:\n" + _describe_specs(specs) + "\n"
        "For each bubble item, report the single letter whose circle is shaded/filled darkest. "
        "Use \"BLANK\" when no circle is shaded and \"MULTIPLE\" when two or more are shaded. "
        "Report the letter exactly as printed on the sheet.\n"
        "For each write-in item, transcribe the handwritten answer exactly as written "
        "(fix obvious spelling slips only when confident); use null when the line is empty.\n"
        "Also report the student ID if one appears anywhere on the page (printed or handwritten, "
        "a code like ABC2024-00123); otherwise null.\n"
        "Reply with ONLY JSON: {\"studentId\": \"...\" or null, "
        "\"answers\": {\"1\": \"B\", \"2\": \"BLANK\", ..., \"41\": \"text or null\"}}."
    )
    data = _ask(image, prompt, max_side=2000, model=model)
    if not data and model is None:
        # The fast model errored out entirely — try the heavier one before
        # giving up on this page.
        if fb := fallback_model():
            data = _ask(image, prompt, max_side=2000, model=fb)
    if not data:
        return None

    raw_answers = data.get("answers")
    if not isinstance(raw_answers, dict):
        print(f"[vision] {model or _MODEL} reply had no answers dict: {str(data)[:300]}", flush=True)
        return None
    print(f"[vision] {model or _MODEL} reported keys: {sorted(raw_answers, key=str)[:60]}", flush=True)

    answers: dict[int, AnswerResult] = {}
    spec_by_number = {spec.number: spec for spec in specs}
    # The model sometimes groups replies by section — {"PART II": {"21": "T"}}
    # — instead of flat {"21": "T"} keys. Unwrap one level of nesting.
    pairs = list(raw_answers.items())
    for key, value in pairs:
        if isinstance(value, dict) and not re.match(r"^\s*\d{1,3}\s*$", str(key)):
            pairs.extend(value.items())
    # Collect every value reported per question — the model may split a
    # write-in answer into sub-keys ("46. Answer 1", "46_2", ...) or report a
    # bubble item more than once. Key prefix "46X" only counts with a
    # non-digit boundary so "461" isn't mistaken for item 46.
    values_by_number: dict[int, list] = {}
    for key, value in pairs:
        match = re.match(r"^\s*(\d{1,3})(?=\D|$)", str(key))
        if not match:
            continue
        number = int(match.group(1))
        if number in spec_by_number:
            values_by_number.setdefault(number, []).append(value)

    def _text_parts(value) -> list[str]:
        if isinstance(value, dict):
            value = list(value.values())
        if isinstance(value, list):
            parts = []
            for v in value:
                parts.extend(_text_parts(v))
            return parts
        return [
            part.strip()
            for part in re.split(r"[\n;,]+", str(value))
            if part.strip() and part.strip().lower() not in ("null", "none", "n/a")
        ] if value else []

    for number, values in values_by_number.items():
        spec = spec_by_number[number]
        if spec.text:
            parts = [p for v in values for p in _text_parts(v)]
            answers[number] = AnswerResult(number, "; ".join(parts) or None, "text", 0.0, {})
            continue
        detected, status = None, "unparseable"
        for value in values:
            if isinstance(value, dict):
                # Bubble item answered as {"answer": "E"} or similar wrapper.
                for inner_key in ("answer", "choice", "value", "letter", "selected"):
                    if inner_key in value:
                        value = value[inner_key]
                        break
            detected, status = _letter_choice(str(value or ""), spec)
            if status != "unparseable":
                break
        if status == "answered":
            answers[number] = AnswerResult(number, detected, "answered", 0.8, {})
        elif status == "multiple":
            answers[number] = AnswerResult(number, None, "multiple", 0.7, {})
        elif status == "blank":
            answers[number] = AnswerResult(number, None, "blank", 0.7, {})
        else:
            print(f"[vision] {model or _MODEL} q{number} unparseable: {values!r}", flush=True)
        # unparseable -> leave the question out entirely

    if len(answers) < min(_MIN_VISION_ANSWERS, len(specs)):
        return None
    student_id = data.get("studentId")
    student_id = str(student_id).strip()[:50] if student_id else None
    return VisionPage(answers, student_id or None)


def _letter_choice(value: str, spec: layout.QuestionSpec) -> tuple[str | None, str]:
    """Map the model's reply for a bubble item to a stored choice + status."""
    value = value.strip().upper()
    if value in ("", "NONE", "NULL", "BLANK", "EMPTY", "NO ANSWER", "N/A"):
        return None, "blank"
    if value in ("MULTIPLE", "SEVERAL", "MANY") or (len(value) > 1 and "," in value):
        return None, "multiple"
    inverse = {str(label).upper(): choice for choice, label in spec.labels.items()}
    # Exact stored letter, printed label, or the label inside a word ("TRUE"->T).
    if value in spec.choices:
        return value, "answered"
    if value in inverse:
        return inverse[value], "answered"
    first = value[:1]
    if first in spec.choices:
        return first, "answered"
    if first in inverse:
        return inverse[first], "answered"
    if value in ("TRUE", "FALSE"):
        label = "T" if value == "TRUE" else "F"
        if label in inverse:
            return inverse[label], "answered"
    if len(value) > 1 and all(ch in spec.choices or ch in inverse for ch in value):
        return None, "multiple"  # "BD" = two shaded letters
    return None, "unparseable"


def read_written_rows(image: np.ndarray, strips: list[tuple[int, np.ndarray]]) -> dict[int, str]:
    """Transcribe handwritten answers on stacked write-in row crops.

    `strips` is (question_number, crop) pairs; the crops are stacked into one
    image with separators so a single request covers every item.
    """
    if not strips:
        return {}
    heights = [s.shape[0] + 8 for _, s in strips]
    width = max(s.shape[1] for _, s in strips)
    canvas = np.full((sum(heights), width), 255, dtype=np.uint8)
    numbers = []
    y = 0
    for number, strip in strips:
        canvas[y : y + strip.shape[0], : strip.shape[1]] = strip
        numbers.append(number)
        y += strip.shape[0] + 8
    prompt = (
        "This image is a vertical stack of cropped rows from an exam answer sheet. "
        "Each row shows a printed item number followed by a handwritten answer (or an empty line). "
        "Transcribe each handwritten answer exactly as written — the writing may be messy. "
        f"The item numbers present are: {', '.join(str(n) for n in numbers)}. "
        "Reply with ONLY JSON mapping item number to answer text, e.g. "
        "{\"41\": \"HyperText Markup Language\", \"42\": null}; null means the line is empty."
    )
    data = _ask(canvas, prompt, max_side=1400)
    if not data:
        return {}
    result = {}
    for number in numbers:
        value = data.get(str(number))
        if value is not None and str(value).strip():
            result[number] = str(value).strip()[:200]
    return result
