"""Optical Mark Recognition for the standardized answer sheet.

Pipeline
1. Decode the upload (JPG/PNG, or the first page of a PDF rendered at 200 DPI).
2. Validate image quality (resolution, blur, brightness, contrast).
3. Locate the four corner markers and correct perspective/rotation with a
   homography to the canonical template coordinates.
4. Use the orientation mark to detect and correct upside-down sheets.
5. Measure the dark-pixel ratio inside every bubble (inner disc only) and
   classify each question as answered, blank, multiple, or uncertain.

No text OCR is used: answers are read only from bubble darkness. A QR code
(personalized sheets only) is decoded to identify the student.
"""

from __future__ import annotations

import base64
import itertools
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

import cv2
import fitz  # PyMuPDF
import numpy as np

from . import layout, vision

# Classification thresholds on the background-normalized fill ratio.
FILLED_THRESHOLD = 0.45
BLANK_THRESHOLD = 0.18
SECOND_MARK_THRESHOLD = 0.30

MIN_SHORT_SIDE = 900
MIN_BLUR_VARIANCE = 60.0
# One student's paper may span at most this many pages (answer sheet + written pages).
MAX_PAGES = 5


class OmrError(Exception):
    """Raised when a sheet cannot be processed; the message is shown to the user.

    `preview` carries the decoded page so the API can show the uploader what
    was actually scanned even when recognition fails; `previews` holds every
    decoded page for multi-page uploads.
    """

    preview: np.ndarray | None = None
    previews: list[np.ndarray] | None = None


@dataclass
class AnswerResult:
    question: int
    detected: str | None
    status: str  # answered | blank | multiple | uncertain
    confidence: float
    fill_ratios: dict[str, float]


@dataclass
class DecodedPage:
    """One decoded upload page plus its vector data when it came from a PDF.

    `words`, `circles` and `text` let us read machine-generated (digital)
    answer sheets that carry no fiducial markers; `digital` is True only when
    the page actually has extractable vector content. `scale` is image pixels
    per PDF point (render DPI / 72).
    """

    image: np.ndarray
    words: list = field(default_factory=list)  # (x0, y0, x1, y1, text) in PDF pts
    circles: list = field(default_factory=list)  # (cx, cy, filled) in PDF pts
    text: str = ""
    digital: bool = False
    scale: float = 1.0


@dataclass
class DigitalSheetResult:
    """Answers read from a machine-generated PDF page (vector bubbles)."""

    answers: dict[int, AnswerResult]
    bubbles: dict[int, list] = field(default_factory=dict)  # q -> [(cx, cy, choice, filled)]
    student_id: str | None = None


@dataclass
class SheetResult:
    answers: list[AnswerResult]
    quality_score: float
    rotation: int
    warnings: list[str] = field(default_factory=list)
    processed_png: bytes = b""
    student_id: str | None = None
    student_id_source: str | None = None  # "qr" | "text"
    page_previews: list[bytes] = field(default_factory=list)  # PNG per uploaded page
    sheet_pages: list[int] = field(default_factory=list)  # 1-based pages holding answer sheets

    def to_dict(self) -> dict:
        return {
            "success": True,
            "qualityScore": round(self.quality_score, 4),
            "rotation": self.rotation,
            "warnings": self.warnings,
            "studentId": self.student_id,
            "studentIdSource": self.student_id_source,
            "sheetPages": self.sheet_pages,
            "pagePreviews": [base64.b64encode(p).decode("ascii") for p in self.page_previews],
            "answers": [
                {
                    "question": a.question,
                    "detected": a.detected,
                    "status": a.status,
                    "confidence": round(a.confidence, 4),
                    "fillRatios": {k: round(v, 4) for k, v in a.fill_ratios.items()},
                }
                for a in self.answers
            ],
            "processedImage": base64.b64encode(self.processed_png).decode("ascii"),
        }


def _vector_circles(page: "fitz.Page") -> list[tuple[float, float, bool]]:
    """Bubble circles drawn on a digital PDF page: (cx, cy, filled) in points."""
    circles = []
    for drawing in page.get_drawings():
        if not any(item[0] == "c" for item in drawing["items"]):
            continue  # only curved paths can be circles
        rect = drawing["rect"]
        if not (4 <= rect.width <= 40 and abs(rect.width - rect.height) <= rect.width * 0.4):
            continue
        fill, stroke = drawing.get("fill"), drawing.get("color")
        filled = bool(fill) and sum(fill[:3]) < 1.5
        if not filled and not (stroke and sum(stroke[:3]) < 1.5):
            continue  # decoration, not a dark bubble outline
        circles.append((rect.x0 + rect.width / 2, rect.y0 + rect.height / 2, filled))
    # Sheets draw stacked circles per bubble — e.g. a green fill and a white
    # fill at the same spot — and whichever is drawn LAST (topmost) decides
    # the visible state. Merge same-position drawings, keeping the last one.
    merged: list[tuple[float, float, bool]] = []
    for cx, cy, filled in circles:
        for i, (mx, my, _) in enumerate(merged):
            if abs(cx - mx) <= 2 and abs(cy - my) <= 2:
                merged[i] = (mx, my, filled)
                break
        else:
            merged.append((cx, cy, filled))
    return merged


def decode_pages(data: bytes, mime_type: str | None) -> list[DecodedPage]:
    """One DecodedPage per upload page: every PDF page, or a single image file."""
    is_pdf = (mime_type or "").lower() == "application/pdf" or data[:5] == b"%PDF-"
    if not is_pdf:
        image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
        if image is None:
            raise OmrError("The file is not a readable JPG, PNG, or PDF image.")
        return [DecodedPage(image)]

    try:
        with fitz.open(stream=data, filetype="pdf") as doc:
            if doc.page_count == 0:
                raise OmrError("The PDF has no pages.")
            if doc.page_count > MAX_PAGES:
                raise OmrError(f"The PDF has {doc.page_count} pages; a paper may have at most {MAX_PAGES}.")
            pages = []
            for page in doc:
                pixmap = page.get_pixmap(dpi=200, colorspace=fitz.csGRAY)
                image = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(pixmap.height, pixmap.width)
                words = [(float(w[0]), float(w[1]), float(w[2]), float(w[3]), str(w[4])) for w in page.get_text("words")]
                pages.append(
                    DecodedPage(
                        image.copy(),
                        words,
                        _vector_circles(page),
                        page.get_text("text"),
                        digital=bool(words or page.get_drawings()),
                        scale=200 / 72,
                    )
                )
            return pages
    except OmrError:
        raise
    except Exception as exc:  # corrupt / encrypted PDF
        raise OmrError("The PDF could not be read. Upload an unprotected scanned PDF.") from exc


def decode(data: bytes, mime_type: str | None) -> np.ndarray:
    """Return a grayscale image from image bytes or the first PDF page."""
    return decode_pages(data, mime_type)[0].image


def assess_quality(gray: np.ndarray) -> tuple[float, list[str]]:
    """Reject unusable images and return a 0..1 quality score with warnings."""
    height, width = gray.shape[:2]
    short_side = min(height, width)
    if short_side < MIN_SHORT_SIDE:
        raise OmrError(
            f"Image resolution is too low ({width}x{height}). Capture or scan the sheet at a higher resolution."
        )

    blur = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(gray.mean())
    contrast = float(gray.std())

    if blur < MIN_BLUR_VARIANCE * 0.3:
        raise OmrError("The image is too blurry to read. Hold the camera steady and retake the photo.")
    if brightness < 60:
        raise OmrError("The image is too dark. Retake the photo in better lighting.")
    if contrast < 20:
        raise OmrError("The image has too little contrast to detect the marks.")

    warnings = []
    if blur < MIN_BLUR_VARIANCE:
        warnings.append("Image is slightly blurry; review the recognized answers carefully.")
    if brightness > 245:
        warnings.append("Image is very bright; faint marks may be missed.")

    score = (
        min(1.0, blur / (MIN_BLUR_VARIANCE * 4)) * 0.5
        + min(1.0, contrast / 70.0) * 0.3
        + min(1.0, short_side / 1600.0) * 0.2
    )
    return score, warnings


def _binarize(gray: np.ndarray) -> np.ndarray:
    blurred = cv2.GaussianBlur(gray, (5, 5), 0)
    _, binary = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    return binary


def find_markers(gray: np.ndarray) -> np.ndarray:
    """Find the four filled square corner markers; returns points ordered TL, TR, BR, BL.

    Detection runs on a downscaled copy (large photos) and falls back to a
    geometric rectangle fit over small solid blobs when the size filter finds
    too few candidates (small or distant markers).
    """
    height, width = gray.shape[:2]
    scale = min(1.0, 1800.0 / max(height, width))
    work = gray if scale == 1.0 else cv2.resize(
        gray, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA
    )
    binary = _binarize(work)
    points = _locate_markers(binary)
    if points is None:
        points = _locate_marker_quad(binary)
    if points is None:
        raise OmrError(
            "Could not locate the four corner markers. Make sure the whole standard answer sheet is visible."
        )
    return (points / scale).astype(np.float32)


def _marker_blobs(binary: np.ndarray, min_ratio: float, extent_min: float) -> list[tuple[float, float, float]]:
    """Solid square-ish dark blobs: (area, cx, cy)."""
    # RETR_LIST: markers sit inside the paper, which itself may be a hole in a
    # dark desk/background region, so external-only contours would miss them.
    contours, _ = cv2.findContours(binary, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    image_area = binary.shape[0] * binary.shape[1]
    candidates = []
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < image_area * min_ratio or area > image_area * 0.02:
            continue
        x, y, w, h = cv2.boundingRect(contour)
        aspect = w / float(h)
        if not 0.6 <= aspect <= 1.6:
            continue
        hull_area = cv2.contourArea(cv2.convexHull(contour))
        if hull_area == 0 or area / hull_area < 0.85:  # must be solid
            continue
        if area / float(w * h) < extent_min:
            continue
        moments = cv2.moments(contour)
        cx, cy = moments["m10"] / moments["m00"], moments["m01"] / moments["m00"]
        candidates.append((area, cx, cy))
    return candidates


def _nearest_corner_points(candidates: list[tuple[float, float, float]], shape) -> np.ndarray | None:
    """Pick the candidate nearest each image corner; None when they collide."""
    height, width = shape
    corners = [(0, 0), (width, 0), (width, height), (0, height)]
    chosen = []
    for corner in corners:
        best = min(candidates, key=lambda c: (c[1] - corner[0]) ** 2 + (c[2] - corner[1]) ** 2)
        chosen.append((best[1], best[2]))
    if len({(round(x), round(y)) for x, y in chosen}) < 4:
        return None
    return np.array(chosen, dtype=np.float32)


def _portrait(points: np.ndarray) -> np.ndarray:
    """Sheets photographed sideways: make the long side vertical (portrait)."""
    top = np.linalg.norm(points[1] - points[0])
    left = np.linalg.norm(points[3] - points[0])
    if top > left * 1.15:
        points = np.roll(points, -1, axis=0)
    return points


def _locate_markers(binary: np.ndarray) -> np.ndarray | None:
    """Original size-based detection: the four biggest marker-sized blobs."""
    candidates = _marker_blobs(binary, min_ratio=0.00025, extent_min=0.6)
    if len(candidates) < 4:
        return None
    # Keep blobs of marker size (drop the smaller orientation mark and stray marks).
    candidates.sort(reverse=True)
    reference = np.median([c[0] for c in candidates[:4]])
    sized = [c for c in candidates if 0.45 * reference <= c[0] <= 2.2 * reference]
    points = _nearest_corner_points(sized, binary.shape)
    return _portrait(points) if points is not None else None


def _locate_marker_quad(binary: np.ndarray) -> np.ndarray | None:
    """Fallback: pick the four small blobs forming the most rectangular quad.

    Scans and distant photos can shrink the markers below the strict area
    floor, and filled bubbles produce similar-size blobs. The marker quad is
    always a near-perfect rectangle spanning the sheet, so we score every
    combination of corner-near blobs on how rectangular it is (equal diagonals
    that bisect each other) and take the best.
    """
    # extent >= 0.85 keeps squares but drops filled circles (~0.785).
    blobs = _marker_blobs(binary, min_ratio=0.00004, extent_min=0.85)
    if len(blobs) < 4:
        return None

    height, width = binary.shape
    corners = [(0, 0), (width, 0), (width, height), (0, height)]
    pool: dict[tuple[int, int], tuple[float, float, float]] = {}
    for corner in corners:
        for area, cx, cy in sorted(blobs, key=lambda b: (b[1] - corner[0]) ** 2 + (b[2] - corner[1]) ** 2)[:4]:
            pool[(round(cx), round(cy))] = (area, cx, cy)
    points_pool = list(pool.values())
    if len(points_pool) < 4:
        return None

    best = None
    for combo in itertools.combinations(points_pool, 4):
        areas = [c[0] for c in combo]
        # The four fiducials print at one size; a stray blob or the smaller
        # orientation mark can't substitute for a missing corner.
        if max(areas) / max(min(areas), 1e-9) > 3.0:
            continue
        pts = np.array([(c[1], c[2]) for c in combo], dtype=np.float64)
        center = pts.mean(axis=0)
        order = np.argsort(np.arctan2(pts[:, 1] - center[1], pts[:, 0] - center[0]))
        p = pts[order]
        d1 = float(np.linalg.norm(p[2] - p[0]))
        d2 = float(np.linalg.norm(p[3] - p[1]))
        mean_diag = (d1 + d2) / 2
        # The marker quad must span a meaningful part of the page.
        if mean_diag < 0.4 * max(height, width):
            continue
        mid_gap = float(np.linalg.norm((p[0] + p[2]) / 2 - (p[1] + p[3]) / 2))
        score = mid_gap / mean_diag + abs(d1 - d2) / mean_diag
        if best is None or score < best[0]:
            best = (score, p)
    if best is None or best[0] > 0.25:
        return None
    points = _nearest_corner_points(
        [(0.0, float(x), float(y)) for x, y in best[1]], binary.shape
    )
    return _portrait(points) if points is not None else None


def warp(gray: np.ndarray, points: np.ndarray) -> np.ndarray:
    destination = np.array(layout.MARKER_CENTERS, dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(points, destination)
    return cv2.warpPerspective(gray, matrix, (layout.WIDTH, layout.HEIGHT), flags=cv2.INTER_LINEAR, borderValue=255)


def _mark_darkness(binary: np.ndarray, center: tuple[int, int], size: int = layout.ORIENTATION_MARK_SIZE) -> float:
    half = size // 2
    x, y = center
    region = binary[y - half : y + half, x - half : x + half]
    return float(region.mean()) / 255.0 if region.size else 0.0


def verify_markers(sheet: np.ndarray) -> None:
    """Reject sheets whose 'markers' were not the printed fiducials.

    The warp maps the detected blobs onto the canonical marker centers, so a
    genuine sheet shows four solid black squares there. A look-alike document
    (e.g. a mock answer sheet without fiducials) only yields a meaningless
    warp — reject it here instead of returning garbage answers.
    """
    binary = _binarize(sheet)
    if any(_mark_darkness(binary, center, layout.MARKER_SIZE) < 0.45 for center in layout.MARKER_CENTERS):
        raise OmrError(
            "This does not look like the standard answer sheet (corner markers not found). "
            "Scan the printed sheet generated by the app."
        )


def correct_orientation(sheet: np.ndarray) -> tuple[np.ndarray, int]:
    """Rotate 180 degrees if the orientation mark is at the bottom-right."""
    binary = _binarize(sheet)
    upright = _mark_darkness(binary, layout.ORIENTATION_MARK_CENTER)
    ox, oy = layout.ORIENTATION_MARK_CENTER
    flipped = _mark_darkness(binary, (layout.WIDTH - ox, layout.HEIGHT - oy))
    if flipped > 0.5 and flipped > upright:
        return cv2.rotate(sheet, cv2.ROTATE_180), 180
    if upright < 0.5:
        raise OmrError("This does not look like the standard answer sheet (orientation mark not found).")
    return sheet, 0


def _fill_ratio(binary: np.ndarray, x: int, y: int) -> float:
    r = layout.SAMPLE_RADIUS
    patch = binary[y - r : y + r + 1, x - r : x + r + 1]
    mask = np.zeros_like(patch)
    cv2.circle(mask, (r, r), r, 255, -1)
    inside = mask > 0
    return float((patch[inside] > 0).mean())


def classify(ratios: dict[str, float]) -> tuple[str | None, str, float]:
    ordered = sorted(ratios.items(), key=lambda kv: kv[1], reverse=True)
    (best_choice, best), (_, second) = ordered[0], ordered[1]

    if best < BLANK_THRESHOLD:
        return None, "blank", min(1.0, (BLANK_THRESHOLD - best) / BLANK_THRESHOLD * 0.5 + 0.5)
    if best >= FILLED_THRESHOLD and second >= FILLED_THRESHOLD:
        return None, "multiple", min(1.0, second / FILLED_THRESHOLD * 0.5 + 0.4)
    if best >= FILLED_THRESHOLD and second < SECOND_MARK_THRESHOLD:
        return best_choice, "answered", min(1.0, (best - second) / 0.5)
    # Faint mark, partial erasure, or a strong second mark: needs a human check.
    return best_choice, "uncertain", max(0.0, min(0.6, best - second))


def read_answers(sheet: np.ndarray, specs: list[layout.QuestionSpec]) -> list[AnswerResult]:
    # Adaptive threshold copes with uneven lighting across phone photos.
    blurred = cv2.GaussianBlur(sheet, (3, 3), 0)
    binary = cv2.adaptiveThreshold(blurred, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 41, 12)

    slots = layout.plan_slots(specs)
    raw = {b: _fill_ratio(binary, b.x, b.y) for slot in slots for b in layout.slot_bubbles(slot)}

    # Normalize by the paper background (most bubbles are empty).
    baseline = float(np.percentile(list(raw.values()), 25)) if raw else 0.0
    span = max(1e-6, 1.0 - baseline)

    results = []
    for spec in specs:
        if spec.text:
            # Write-in items have no bubbles; faculty scores them by hand.
            results.append(AnswerResult(spec.number, None, "text", 0.0, {}))
            continue
        ratios = {
            b.choice: max(0.0, (value - baseline) / span)
            for slot in slots
            if slot.question == spec.number
            for b, value in ((b, raw[b]) for b in layout.slot_bubbles(slot))
        }
        detected, status, confidence = classify(ratios)
        results.append(AnswerResult(spec.number, detected, status, confidence, ratios))
    return results


def annotate(sheet: np.ndarray, answers: list[AnswerResult], specs: list[layout.QuestionSpec]) -> bytes:
    color = cv2.cvtColor(sheet, cv2.COLOR_GRAY2BGR)
    palette = {"answered": (46, 125, 50), "blank": (150, 150, 150), "multiple": (40, 40, 200), "uncertain": (0, 140, 230)}
    slots = layout.plan_slots(specs)
    for answer in answers:
        question_slots = [s for s in slots if s.question == answer.question]
        for slot in question_slots:
            for bubble in layout.slot_bubbles(slot):
                if bubble.choice == answer.detected or (
                    answer.status == "multiple" and answer.fill_ratios.get(bubble.choice, 0.0) >= FILLED_THRESHOLD
                ):
                    _, radius = layout.bubble_spacing(len(slot.choices))
                    cv2.circle(color, (bubble.x, bubble.y), radius + 4, palette[answer.status], 3)
            if answer.status in ("uncertain", "multiple"):
                left, top = layout.slot_origin(slot.index)
                cv2.rectangle(color, (left + 2, top + 4), (left + layout.BLOCK_WIDTH - 12, top + layout.ROW_HEIGHT - 4), palette[answer.status], 2)
    ok, encoded = cv2.imencode(".jpg", color, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return encoded.tobytes() if ok else b""


def _jpg_bytes(image: np.ndarray, max_side: int = 1600, quality: int = 80) -> bytes:
    h, w = image.shape[:2]
    scale = min(1.0, max_side / max(h, w))
    if scale < 1.0:
        image = cv2.resize(image, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return encoded.tobytes() if ok else b""


def encode_jpeg(image: np.ndarray, max_side: int = 1600) -> str:
    """Base64 JPEG of a sheet image, downscaled to max_side px on the long edge."""
    return base64.b64encode(_jpg_bytes(image, max_side)).decode("ascii")


def _document_quad(image: np.ndarray) -> np.ndarray | None:
    """Find the page's four edges in a camera photo — CamScanner-style.

    Returns the corner quad (TL, TR, BR, BL) in original-image coordinates,
    or None when no page-sized quadrilateral stands out.
    """
    h, w = image.shape[:2]
    scale = min(1.0, 1000.0 / max(h, w))
    small = cv2.resize(image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1.0 else image
    gray = small if small.ndim == 2 else cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (5, 5), 0)
    edges = cv2.Canny(gray, 50, 150)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=2)
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    frame_area = small.shape[0] * small.shape[1]
    best, best_area = None, frame_area * 0.3  # must cover at least ~30% of the frame
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:10]:
        approx = cv2.approxPolyDP(contour, 0.02 * cv2.arcLength(contour, True), True)
        if len(approx) == 4 and cv2.isContourConvex(approx):
            area = cv2.contourArea(approx)
            if area > best_area:
                best, best_area = approx, area
    if best is None:
        return None
    quad = best.reshape(4, 2).astype(np.float32) / scale
    # Order TL, TR, BR, BL: smallest sum = TL, largest sum = BR,
    # smallest difference (y - x) = TR, largest difference = BL.
    sums = quad.sum(axis=1)
    diffs = (quad[:, 1] - quad[:, 0])
    return np.array([
        quad[np.argmin(sums)],
        quad[np.argmin(diffs)],
        quad[np.argmax(sums)],
        quad[np.argmax(diffs)],
    ], dtype=np.float32)


def _enhance(image: np.ndarray) -> np.ndarray:
    """CamScanner-style cleanup: gentle contrast boost on the luminance."""
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    if image.ndim == 2:
        return clahe.apply(image)
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = clahe.apply(l)
    return cv2.cvtColor(cv2.merge([l, a, b]), cv2.COLOR_LAB2BGR)


def _warp_to_quad(image: np.ndarray, quad: np.ndarray) -> np.ndarray | None:
    """Perspective-rectify the page region inside `quad` (TL, TR, BR, BL)."""
    tl, tr, br, bl = quad.astype(np.float32)
    width = max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))
    height = max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))
    if width < 200 or height < 200:
        return None
    scale = min(1.0, 2200.0 / height)
    w, h = int(width * scale), int(height * scale)
    dst = np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], dtype=np.float32)
    warped = cv2.warpPerspective(image, cv2.getPerspectiveTransform(quad.astype(np.float32), dst), (w, h))
    return _enhance(warped)


def _document_warp(image: np.ndarray, quad: np.ndarray | None = None) -> np.ndarray | None:
    """Rectify a photographed page to a flat, enhanced top-down view."""
    quad = _document_quad(image) if quad is None else np.asarray(quad, dtype=np.float32)
    if quad is None or quad.shape != (4, 2):
        return None
    return _warp_to_quad(image, quad)


def read_student_qr(sheet: np.ndarray, original: np.ndarray | None = None) -> str | None:
    """Decode the optional student QR code printed on personalized sheets.

    Tries the header region of the corrected sheet first, then the whole
    corrected sheet and finally the original photo.
    """
    detector = cv2.QRCodeDetector()
    top = max(0, layout.QR_TOP - 40)
    left = max(0, layout.QR_LEFT - 40)
    header = sheet[top:layout.QR_TOP + layout.QR_SIZE + 40, left:layout.WIDTH - layout.MARKER_MARGIN - layout.MARKER_SIZE]
    for image in (header, sheet, original):
        if image is None or image.size == 0:
            continue
        try:
            text, _, _ = detector.detectAndDecode(image)
        except cv2.error:
            continue
        text = (text or "").strip()
        if text:
            return text[:50]
    return None


# ---------- Digital sheets (machine-generated PDFs without fiducials) ----------
#
# Printed practice/answer sheets produced digitally carry no corner markers,
# but their vector content is exact: numbered items, letter labels above the
# bubbles, and filled-circle drawings. This reader anchors on the printed item
# numbers, so it works for any layout — but only on vector PDFs, never on
# scanned/photographed documents (those still need the standard sheet).

_ITEM_NUMBER = re.compile(r"^(\d{1,3})\.$")
# Sub-answer labels on enumeration lines: "1) x", "1: x", "1- x", "Answer 1: x".
_SUB_ANSWER = re.compile(r"^(?:answer\s*)?(\d+)\s*[:\-)]\s*(.*)$", re.IGNORECASE)
# The captured ID must contain a digit — otherwise nearby labels like
# "STUDENT ID:\nBSIT 3-F3" make the regex grab the program name instead.
_STUDENT_ID = re.compile(r"Student\s*ID\s*:?\s*([A-Za-z0-9][A-Za-z0-9\-]*\d[A-Za-z0-9\-]{2,48})", re.IGNORECASE)
_ID_PATTERN = re.compile(r"\b([A-Z]{2,6}\d{3,}-\d{3,})\b")
# A page needs at least this many real bubble rows to count as an answer sheet.
MIN_DIGITAL_ROWS = 4


def _digital_student(page: DecodedPage) -> str | None:
    match = _STUDENT_ID.search(page.text)
    if match:
        return match.group(1)
    match = _ID_PATTERN.search(page.text)
    return match.group(1) if match else None


def _letter_above(page: DecodedPage, cx: float, cy: float) -> str | None:
    """Choice label printed directly above a circle (A-J, T, F ...)."""
    best = None
    for x0, y0, x1, y1, word in page.words:
        label = word.strip().upper()
        if not re.fullmatch(r"[A-Z]{1,3}", label):
            continue
        if abs((x0 + x1) / 2 - cx) <= 9 and 1 <= cy - y1 <= 30 and (best is None or y1 > best[1]):
            best = (label, y1)
    return best[0] if best else None


_NO_ANSWER = re.compile(r"^\(?\s*(no\s*answer|none|n/?a|blank|wala)\s*\)?\s*$", re.IGNORECASE)


def _is_no_answer(text: str | None) -> bool:
    return bool(text) and bool(_NO_ANSWER.match(text.strip()))


def _digital_written(page: DecodedPage, items: list, x0: float, y0: float, x1: float, y1: float) -> str | None:
    """Text written on a write-in item's line(s) in a digital sheet.

    Numbered sub-lines ("1) ...", "2) ...") belong to enumeration items;
    otherwise the words on the item's own line are the answer.
    """
    below = [item for item in items if abs(item[1] - x0) < 24 and item[2] > y1 + 2]
    bottom = min((item[2] for item in below), default=1e9)
    band = sorted(
        (wy0, wx0, w)
        for wx0, wy0, _, _, w in page.words
        if wy0 >= y0 - 3 and wy0 < bottom - 1 and wx0 > x1 - 30
    )
    # Group words into visual lines — 4px buckets split "Answer 1:" from its
    # answer when glyphs sit a pixel apart, so join by y-proximity instead.
    grouped: list[list[tuple[float, str]]] = []
    line_y: float | None = None
    for wy0, wx0, w in band:
        if line_y is None or wy0 - line_y > 6:
            grouped.append([])
            line_y = wy0
        grouped[-1].append((wx0, w))
    sub_answers, same_line = [], ""
    for i, words in enumerate(grouped):
        line = " ".join(w for _, w in sorted(words)).strip()
        match = _SUB_ANSWER.match(line)
        if match:
            sub_answers.append(match.group(2).strip())
        elif i == 0:
            same_line = re.sub(r"^\d{1,3}\.?\s*", "", line).strip()
            # The item number and "Answer 1: ..." can share one line.
            match = _SUB_ANSWER.match(same_line)
            if match:
                sub_answers.append(match.group(2).strip())
                same_line = ""
    if sub_answers:
        kept = [s for s in sub_answers if s and not _is_no_answer(s)]
        return "; ".join(kept) or None
    return None if _is_no_answer(same_line) else (same_line or None)


def read_digital_answers(page: DecodedPage, specs: list[layout.QuestionSpec]) -> DigitalSheetResult:
    """Answers from a machine-generated sheet page, anchored on item numbers."""
    spec_by_number = {spec.number: spec for spec in specs}
    items = []
    for x0, y0, x1, y1, word in page.words:
        match = _ITEM_NUMBER.match(word)
        if match and int(match.group(1)) in spec_by_number:
            items.append((int(match.group(1)), x0, y0, x1, y1))

    answers: dict[int, AnswerResult] = {}
    bubbles: dict[int, list] = {}
    for number, x0, y0, x1, y1 in items:
        if number in answers:
            continue
        spec = spec_by_number[number]
        if spec.text:
            answers[number] = AnswerResult(number, _digital_written(page, items, x0, y0, x1, y1), "text", 0.0, {})
            continue
        row = sorted(
            (c for c in page.circles if y0 - 8 <= c[1] <= y1 + 12 and c[0] > x1 + 2),
            key=lambda c: c[0],
        )[: len(spec.choices)]
        if len(row) < len(spec.choices):
            continue  # no bubble row here — not this item's row
        inverse = {label: choice for choice, label in spec.labels.items()}
        ratios: dict[str, float] = {}
        picked = []
        for i, (cx, cy, filled) in enumerate(row):
            printed = _letter_above(page, cx, cy)
            choice = inverse.get(printed, printed if printed in spec.choices else None) if printed else None
            if choice is None:
                choice = spec.choices[i] if i < len(spec.choices) else None
            if choice is None:
                continue
            picked.append((cx, cy, choice, filled))
            ratios[choice] = 1.0 if filled else 0.0
        bubbles[number] = picked
        marked = [choice for _, _, choice, filled in picked if filled]
        if len(marked) == 1:
            answers[number] = AnswerResult(number, marked[0], "answered", 0.98, ratios)
        elif len(marked) > 1:
            answers[number] = AnswerResult(number, None, "multiple", 0.9, ratios)
        else:
            answers[number] = AnswerResult(number, None, "blank", 0.9, ratios)
    return DigitalSheetResult(answers, bubbles, _digital_student(page))


def annotate_digital(page: DecodedPage, result: DigitalSheetResult) -> bytes:
    """Ring the detected marks on a rendered digital-sheet page."""
    color = cv2.cvtColor(page.image, cv2.COLOR_GRAY2BGR)
    palette = {"answered": (46, 125, 50), "blank": (150, 150, 150), "multiple": (40, 40, 200), "uncertain": (0, 140, 230)}
    ring = max(10, int(9 * page.scale))
    for number, bubbles in result.bubbles.items():
        answer = result.answers.get(number)
        if answer is None:
            continue
        for cx, cy, choice, filled in bubbles:
            if choice == answer.detected or (answer.status == "multiple" and filled):
                cv2.circle(color, (int(round(cx * page.scale)), int(round(cy * page.scale))), ring, palette[answer.status], 3)
    ok, encoded = cv2.imencode(".jpg", color, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return encoded.tobytes() if ok else b""


def _write_in_strips(sheet: np.ndarray, specs: list[layout.QuestionSpec]) -> list[tuple[int, np.ndarray]]:
    """Row crops of write-in (identification/enumeration) items for handwriting OCR."""
    strips = []
    height, width = sheet.shape[:2]
    spec_by_number = {s.number: s for s in specs}
    for slot in layout.plan_slots(specs):
        if slot.question is None or slot.continuation:
            continue
        spec = spec_by_number.get(slot.question)
        if spec is None or not spec.text:
            continue
        left, top = layout.slot_origin(slot.index)
        y0, y1 = max(0, top - 6), min(height, top + layout.ROW_HEIGHT + 6)
        x0, x1 = max(0, left - 12), min(width, left + layout.BLOCK_WIDTH + 30)
        if y1 - y0 > 10 and x1 - x0 > 40:
            strips.append((slot.question, sheet[y0:y1, x0:x1]))
    return strips


# Merge order when several pages hold a sheet: a firmer read wins over a weaker one.
_ANSWER_RANK = {"answered": 4, "multiple": 3, "uncertain": 2, "text": 1, "blank": 0}


def _better(a: AnswerResult, b: AnswerResult) -> AnswerResult:
    """The more informative of two reads of the same question."""
    return max(
        a, b, key=lambda r: (_ANSWER_RANK.get(r.status, 0), r.detected is not None, r.confidence)
    )


def process_files(files: list[tuple[bytes, str | None]], question_count: int, choices: list[str],
                  sections: list[dict] | None = None, corners: list | None = None) -> SheetResult:
    """Read every page of one student's paper (PDF and/or image files).

    A student's upload may be a multi-page PDF or several page photos: the
    standard answer sheet page(s) are OMR-read and merged, every page is sent
    back as a preview so written pages stay visible to the reviewer.
    """
    specs = layout.build_specs(question_count, choices, sections)  # validates early
    try:
        layout.plan_slots(specs)  # the standard grid may not fit dense exams
        fits_standard_sheet = True
        slot_error: ValueError | None = None
    except ValueError as exc:
        # e.g. a 100-item exam whose A-J matching rows need 125 slots: no
        # standard sheet exists for it, but a digital sheet can still be read.
        fits_standard_sheet = False
        slot_error = exc

    pages: list[DecodedPage] = []
    for file_index, (data, mime_type) in enumerate(files):
        decoded = decode_pages(data, mime_type)
        # User-adjusted crop corners (camera captures): rectify the page with
        # the quad the reviewer drew instead of auto-detecting the edges.
        try:
            quad = np.asarray((corners or [])[file_index], dtype=np.float32)
        except (IndexError, TypeError, ValueError, KeyError):
            quad = None
        if quad is not None and quad.shape != (4, 2):
            quad = None
        if quad is not None and decoded and not decoded[0].digital:
            warped = _warp_to_quad(decoded[0].image, quad)
            if warped is not None:
                decoded[0].image = warped
        pages.extend(decoded)
    if not pages:
        raise OmrError("No readable page was found in the upload.")
    if len(pages) > MAX_PAGES:
        exc = OmrError(f"The paper has {len(pages)} pages; the maximum is {MAX_PAGES}.")
        exc.preview = pages[0].image
        exc.previews = [p.image for p in pages[:MAX_PAGES]]
        raise exc

    merged: dict[int, AnswerResult] = {}
    quality_scores: list[float] = []
    warnings: list[str] = []
    sheet_pages: list[int] = []
    first_sheet: np.ndarray | None = None
    digital_first: int | None = None  # index of the first digital sheet page
    digital_results: dict[int, DigitalSheetResult] = {}
    vision_first: int | None = None  # index of the first vision-read page
    rotation = 0
    student_id = None
    student_id_source = None
    # Keep the error from the page that got furthest so the message is relevant.
    best_error: tuple[int, OmrError] | None = None

    for index, page in enumerate(pages):
        if not fits_standard_sheet:
            break  # a standard sheet can't hold this exam — only digital pages can
        stage = 0
        try:
            quality, page_warnings = assess_quality(page.image)
            stage = 1
            sheet = warp(page.image, find_markers(page.image))
            stage = 2
            verify_markers(sheet)
            stage = 3
            sheet, rot = correct_orientation(sheet)
        except OmrError as exc:
            # A loose page photographed at an angle: find its edges, rectify
            # it CamScanner-style, and give the standard path one more shot.
            # The rectified image also feeds the vision reader and previews.
            rectified = None if page.digital else _document_warp(page.image)
            if rectified is None:
                if best_error is None or stage > best_error[0]:
                    best_error = (stage, exc)
                continue
            page.image = rectified
            try:
                quality, page_warnings = assess_quality(rectified)
                sheet = warp(rectified, find_markers(rectified))
                verify_markers(sheet)
                sheet, rot = correct_orientation(sheet)
            except OmrError:
                if best_error is None or stage > best_error[0]:
                    best_error = (stage, exc)
                continue

        for answer in read_answers(sheet, specs):
            merged[answer.question] = _better(merged[answer.question], answer) if answer.question in merged else answer
        quality_scores.append(quality)
        warnings.extend(page_warnings)
        sheet_pages.append(index + 1)
        if first_sheet is None:
            first_sheet = sheet
            rotation = rot
        if not student_id:
            student_id = read_student_qr(sheet, page.image)
            student_id_source = "qr" if student_id else student_id_source

    if first_sheet is None and any(page.digital for page in pages):
        # No standard sheet anywhere — the upload may be a machine-generated
        # PDF whose bubbles are vector drawings rather than fiducial-marked.
        candidates = {i: read_digital_answers(page, specs) for i, page in enumerate(pages) if page.digital}
        bubble_rows = sum(len(d.bubbles) for d in candidates.values())
        if bubble_rows >= MIN_DIGITAL_ROWS:
            for index, d in sorted(candidates.items()):
                if not d.answers:
                    continue
                for answer in d.answers.values():
                    merged[answer.question] = _better(merged[answer.question], answer) if answer.question in merged else answer
                digital_results[index] = d
                sheet_pages.append(index + 1)
                if digital_first is None:
                    digital_first = index
            if sheet_pages:
                quality_scores.append(0.99)
                warnings.append("Digital answer sheet detected; marks were read from the document directly.")
                for _, d in sorted(candidates.items()):
                    if d.student_id:
                        student_id, student_id_source = d.student_id, "text"
                        break

    if first_sheet is None and digital_first is None and vision.enabled():
        # Non-standard printed sheet (or a very poor photo): let the vision
        # model read whatever layout it sees — bubbles and handwriting alike.
        # Pages are read in parallel; each call can take tens of seconds.
        def _vision_pass(model: str | None, only: list[int] | None = None,
                         spec_list: list | None = None) -> dict[int, "vision.VisionPage"]:
            targets = only if only is not None else list(range(len(pages)))
            page_specs = spec_list or specs
            with ThreadPoolExecutor(max_workers=min(4, len(targets))) as pool:
                return {
                    index: result
                    for index, result in zip(
                        targets,
                        pool.map(lambda i: vision.read_sheet(pages[i].image, page_specs, model=model), targets),
                    )
                    # A page counts only when at least one mark was actually
                    # read — an all-blank/empty reply means nothing was found.
                    if result is not None
                    and any(
                        a.status in ("answered", "multiple", "uncertain") or a.detected
                        for a in result.answers.values()
                    )
                }

        def _merge_vision(vision_results: dict, new_results: dict) -> None:
            for idx, result in new_results.items():
                base = vision_results.get(idx)
                if base is None:
                    vision_results[idx] = result
                else:
                    for q, ans in result.answers.items():
                        base.answers[q] = _better(base.answers[q], ans) if q in base.answers else ans

        vision_results = _vision_pass(None)
        reported = {q for r in vision_results.values() for q in r.answers}
        unreported = [s.number for s in specs if s.number not in reported]
        if unreported and (retry_model := vision.fallback_model()):
            # Items the fast model never reported — it may have skipped a
            # section, dropped a page, or hit a transient API error. Re-read
            # every page with the heavier model and merge per item; _better()
            # keeps the stronger of the two reads (answered beats blank).
            print(f"[vision] {len(unreported)} items unreported, retrying with {retry_model}: {unreported}", flush=True)
            _merge_vision(vision_results, _vision_pass(retry_model))
            # Still missing? A focused pass naming only the absent items —
            # a smaller task is far more reliable than re-reading everything.
            reported = {q for r in vision_results.values() for q in r.answers}
            still_specs = [s for s in specs if s.number not in reported]
            if still_specs:
                print(f"[vision] {len(still_specs)} still missing, targeted pass: "
                      f"{[s.number for s in still_specs]}", flush=True)
                _merge_vision(vision_results, _vision_pass(retry_model, spec_list=still_specs))
        for index, result in sorted(vision_results.items()):
            for answer in result.answers.values():
                merged[answer.question] = (
                    _better(merged[answer.question], answer) if answer.question in merged else answer
                )
            sheet_pages.append(index + 1)
            if vision_first is None:
                vision_first = index
            if not student_id and result.student_id:
                student_id, student_id_source = result.student_id, "vision"
        if vision_first is not None:
            quality_scores.append(0.7)
            warnings.append("AI vision read this sheet (non-standard layout) — verify the answers carefully.")

    if first_sheet is None and digital_first is None and vision_first is None:
        if best_error:
            exc = best_error[1]
        elif not fits_standard_sheet:
            exc = OmrError(
                f"{slot_error} The upload is not a digital answer sheet either — "
                "use a printed standard sheet (if it fits) or a generated digital sheet."
            )
        else:
            exc = OmrError(
                "No answer sheet page was found in the file."
                + (
                    " The AI reader could not read it either — rescan or upload a clearer copy."
                    if vision.enabled()
                    else ""
                )
            )
        exc.preview = pages[0].image
        exc.previews = [p.image for p in pages]
        raise exc

    if len(sheet_pages) > 1:
        warnings.append(f"{len(sheet_pages)} answer-sheet pages were found; their marks were merged.")

    if first_sheet is not None and vision.enabled():
        # Bubbles can't capture write-in answers — transcribe the handwriting
        # so identification/enumeration items can be auto-scored too.
        strips = _write_in_strips(first_sheet, specs)
        if strips:
            written_text = vision.read_written_rows(first_sheet, strips)
            if written_text:
                warnings.append("Handwritten answers were transcribed by AI — verify them carefully.")
            for number, text in written_text.items():
                existing = merged.get(number)
                if existing is not None and existing.status == "text" and not existing.detected:
                    merged[number] = AnswerResult(number, text, "text", 0.0, {})

    answers = [merged[number] for number in sorted(merged)]
    flagged = sum(a.status in ("uncertain", "multiple") for a in answers)
    if flagged:
        warnings.append(f"{flagged} item(s) need manual verification.")
    written = sum(a.status == "text" for a in answers)
    if written:
        warnings.append(f"{written} written item(s) require manual scoring.")

    if first_sheet is not None:
        processed_png = annotate(first_sheet, answers, specs)
    elif digital_first is not None:
        processed_png = annotate_digital(pages[digital_first], digital_results[digital_first])
    else:
        # Vision-read page: no bubble geometry to annotate — show the scan.
        processed_png = _jpg_bytes(pages[vision_first].image, quality=85)

    previews = [_jpg_bytes(page.image) for page in pages]
    for index, result in digital_results.items():
        annotated = annotate_digital(pages[index], result)
        if annotated:
            previews[index] = annotated

    return SheetResult(
        answers,
        max(quality_scores),
        rotation,
        warnings,
        processed_png,
        student_id,
        student_id_source,
        previews,
        sheet_pages,
    )


def process(data: bytes, mime_type: str | None, question_count: int, choices: list[str],
            sections: list[dict] | None = None) -> SheetResult:
    return process_files([(data, mime_type)], question_count, choices, sections)
