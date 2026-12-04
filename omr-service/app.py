"""HTTP API of the OMR service. Called only by the Laravel backend.

Run:  .venv\\Scripts\\python -m uvicorn app:app --host 127.0.0.1 --port 8001
Set OMR_SERVICE_TOKEN to require a shared secret in the X-OMR-Token header.
"""

import json
import os
from pathlib import Path

import fitz  # PyMuPDF

from fastapi import FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from omr import layout, processor, template

MAX_UPLOAD_BYTES = 25 * 1024 * 1024


def _load_env() -> None:
    """Read key=value pairs from omr-service/.env (e.g. OMR_VISION_API_KEY)."""
    env_file = Path(__file__).with_name(".env")
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env()

app = FastAPI(title="MinSU Exam Checker OMR Service", version="1.0")


def _authorize(token: str | None) -> None:
    expected = os.environ.get("OMR_SERVICE_TOKEN")
    if expected and token != expected:
        raise HTTPException(status_code=401, detail="Invalid OMR service token.")


def _parse_choices(value: str) -> list[str]:
    choices = [c.strip().upper() for c in value.split(",") if c.strip()]
    try:
        layout.validate_choices(choices)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return choices


def _parse_sections(value: str | None) -> list[dict] | None:
    """JSON-encoded exam sections ([{title, type, items}]) from query/form data."""
    if not value:
        return None
    try:
        sections = json.loads(value)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=422, detail="sections must be a JSON array.") from exc
    if not isinstance(sections, list) or not all(isinstance(s, dict) for s in sections):
        raise HTTPException(status_code=422, detail="sections must be a JSON array of objects.")
    return sections


def _check_specs(questions: int, choices: list[str], sections: list[dict] | None) -> None:
    try:
        layout.plan_slots(layout.build_specs(questions, choices, sections))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "maxQuestions": layout.MAX_QUESTIONS, "choices": list(layout.ALL_CHOICES)}


@app.get("/template")
def answer_sheet(
    questions: int = Query(..., ge=1, le=layout.MAX_QUESTIONS),
    choices: str = Query("A,B,C,D"),
    title: str = Query("", max_length=120),
    subtitle: str = Query("", max_length=160),
    sections: str | None = Query(default=None),
    x_omr_token: str | None = Header(default=None),
) -> Response:
    _authorize(x_omr_token)
    parsed_choices = _parse_choices(choices)
    parsed_sections = _parse_sections(sections)
    _check_specs(questions, parsed_choices, parsed_sections)
    pdf = template.render_pdf(questions, parsed_choices, title, subtitle, sections=parsed_sections)
    return Response(pdf, media_type="application/pdf")


class Student(BaseModel):
    number: str = Field(..., min_length=1, max_length=50)
    name: str = Field("", max_length=120)


class PersonalizedTemplate(BaseModel):
    questions: int = Field(..., ge=1, le=layout.MAX_QUESTIONS)
    choices: str = "A,B,C,D"
    title: str = Field("", max_length=120)
    subtitle: str = Field("", max_length=160)
    labels: dict[str, str] | None = None
    sections: list[dict] | None = None
    students: list[Student] = Field(..., min_length=1, max_length=300)


@app.post("/template/personalized")
def personalized_sheets(body: PersonalizedTemplate, x_omr_token: str | None = Header(default=None)) -> Response:
    """One page per student with the name, ID and a QR code used for auto-matching."""
    _authorize(x_omr_token)
    choices = _parse_choices(body.choices)
    _check_specs(body.questions, choices, body.sections)
    labels = {k.upper(): v[:3] for k, v in (body.labels or {}).items() if k.upper() in choices}
    pdf = template.render_pdf(body.questions, choices, body.title, body.subtitle,
                              [(s.number, s.name) for s in body.students], labels or None, body.sections)
    return Response(pdf, media_type="application/pdf")


@app.post("/extract-text")
async def extract_text(file: UploadFile = File(...), x_omr_token: str | None = Header(default=None)) -> JSONResponse:
    """Plain text of a digital (non-scanned) PDF, used to import class records and answer keys."""
    _authorize(x_omr_token)
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is too large.")
    try:
        with fitz.open(stream=data, filetype="pdf") as doc:
            pages = [page.get_text("text") for page in doc]
    except Exception:
        return JSONResponse(status_code=422, content={"success": False, "message": "The PDF could not be read."})
    text = "\n".join(pages)
    return JSONResponse({"success": True, "pages": len(pages), "text": text, "hasText": bool(text.strip())})


@app.post("/process")
async def process_sheet(
    file: UploadFile | None = File(default=None),
    files: list[UploadFile] | None = File(default=None),
    questions: int = Form(..., ge=1, le=layout.MAX_QUESTIONS),
    choices: str = Form("A,B,C,D"),
    sections: str | None = Form(default=None),
    corners: str | None = Form(default=None),
    x_omr_token: str | None = Header(default=None),
) -> JSONResponse:
    _authorize(x_omr_token)
    uploads = [u for u in [file, *(files or [])] if u is not None]
    if not uploads:
        raise HTTPException(status_code=422, detail="Attach the scanned answer sheet file(s).")
    if len(uploads) > processor.MAX_PAGES:
        raise HTTPException(status_code=422, detail=f"A paper may have at most {processor.MAX_PAGES} pages/files.")

    sources = []
    for upload in uploads:
        data = await upload.read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail=f"{upload.filename or 'The file'} is too large.")
        sources.append((data, upload.content_type))

    try:
        try:
            parsed_corners = json.loads(corners) if corners else None
        except json.JSONDecodeError:
            parsed_corners = None
        if not isinstance(parsed_corners, list):
            parsed_corners = None
        result = processor.process_files(
            sources, questions, _parse_choices(choices), _parse_sections(sections), parsed_corners
        )
    except ValueError as exc:
        return JSONResponse(status_code=422, content={"success": False, "message": str(exc)})
    except processor.OmrError as exc:
        # Expected, user-correctable failure (bad photo, wrong sheet, etc.).
        # The decoded page(s) go back too, so the UI can show what was scanned.
        content: dict = {"success": False, "message": str(exc)}
        if exc.preview is not None:
            content["processedImage"] = processor.encode_jpeg(exc.preview)
        if exc.previews:
            content["pagePreviews"] = [processor.encode_jpeg(page) for page in exc.previews]
        return JSONResponse(status_code=422, content=content)

    return JSONResponse(result.to_dict())
