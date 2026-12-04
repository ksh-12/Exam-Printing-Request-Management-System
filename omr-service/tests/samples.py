"""Builds sample answer sheet images that simulate scans and phone photos.

Sheets are rendered from the real template, marked like a student would
(solid, faint, partial and double marks), then degraded with perspective,
rotation, lighting gradients, noise, blur and JPEG compression.
"""

import io
import random

import cv2
import fitz
import numpy as np
from PIL import ImageDraw

from omr import layout, template

SOLID = 35
FAINT = 175


def marked_sheet(answers: dict[int, str | list[str] | None], question_count: int, choices=("A", "B", "C", "D"),
                 darkness: dict[int, int] | None = None, partial: set[int] | None = None) -> np.ndarray:
    image = template.render(question_count, list(choices), "Sample Exam", "BSIT 2 - F1")
    draw = ImageDraw.Draw(image)
    darkness = darkness or {}
    partial = partial or set()
    rng = random.Random(question_count)

    for question, value in answers.items():
        marks = [value] if isinstance(value, str) else (value or [])
        for choice in marks:
            x, y = layout.bubble_center(question, choice)
            # Hand-shaded marks are slightly off-center and not perfectly round.
            x += rng.randint(-2, 2)
            y += rng.randint(-2, 2)
            r = layout.BUBBLE_RADIUS - 2
            shade = darkness.get(question, SOLID)
            if question in partial:
                draw.pieslice((x - r, y - r, x + r, y + r), 0, 150, fill=shade)
            else:
                draw.ellipse((x - r, y - r + rng.randint(0, 2), x + r, y + r), fill=shade)
    return np.array(image)


def photograph(sheet: np.ndarray, *, scale=1.4, angle=0.0, tilt=0.0, noise=6.0, blur=0, lighting=True,
               jpeg_quality=80, background=110, rotate90=False, seed=1) -> bytes:
    rng = np.random.default_rng(seed)
    h, w = sheet.shape
    sheet = cv2.resize(sheet, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)
    h, w = sheet.shape

    pad = int(0.12 * max(h, w))
    canvas_w, canvas_h = w + 2 * pad, h + 2 * pad
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    t = tilt * w
    dst = np.float32([[pad + t, pad], [pad + w - t * 0.5, pad + t * 0.3], [pad + w, pad + h], [pad, pad + h - t * 0.2]])
    matrix = cv2.getPerspectiveTransform(src, dst)
    photo = cv2.warpPerspective(sheet, matrix, (canvas_w, canvas_h), borderValue=background)

    if angle:
        rot = cv2.getRotationMatrix2D((canvas_w / 2, canvas_h / 2), angle, 1.0)
        photo = cv2.warpAffine(photo, rot, (canvas_w, canvas_h), borderValue=background)

    photo = photo.astype(np.float32)
    if lighting:
        gradient = np.linspace(0.82, 1.05, canvas_w, dtype=np.float32)[None, :]
        photo *= gradient
    if noise:
        photo += rng.normal(0, noise, photo.shape)
    photo = np.clip(photo, 0, 255).astype(np.uint8)
    if blur:
        photo = cv2.GaussianBlur(photo, (blur | 1, blur | 1), 0)
    if rotate90:
        photo = cv2.rotate(photo, cv2.ROTATE_90_CLOCKWISE)

    ok, encoded = cv2.imencode(".jpg", photo, [cv2.IMWRITE_JPEG_QUALITY, jpeg_quality])
    assert ok
    return encoded.tobytes()


def as_pdf(sheet: np.ndarray) -> bytes:
    ok, png = cv2.imencode(".png", sheet)
    assert ok
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=png.tobytes())
    buffer = io.BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def random_key(question_count: int, choices=("A", "B", "C", "D"), seed=7) -> dict[int, str]:
    rng = random.Random(seed)
    return {q: rng.choice(choices) for q in range(1, question_count + 1)}
