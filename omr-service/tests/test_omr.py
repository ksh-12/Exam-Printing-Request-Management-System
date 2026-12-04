import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import app
from omr import processor
from tests import samples

CONDITIONS = {
    "flatbed scan": dict(scale=1.4, noise=3, lighting=False, jpeg_quality=92),
    "phone photo": dict(scale=1.5, tilt=0.04, noise=6, jpeg_quality=80),
    "rotated 6 deg": dict(scale=1.4, angle=6, noise=5),
    "rotated -12 deg": dict(scale=1.4, angle=-12, noise=5),
    "upside down": dict(scale=1.4, angle=180, noise=5),
    "sideways": dict(scale=1.4, rotate90=True, noise=5),
    "strong perspective": dict(scale=1.6, tilt=0.09, noise=6),
    "slight blur": dict(scale=1.4, blur=3, noise=4),
    "low quality jpeg": dict(scale=1.3, noise=8, jpeg_quality=45),
}


def _read(data: bytes, n: int, choices=("A", "B", "C", "D"), mime="image/jpeg"):
    return processor.process(data, mime, n, list(choices)).answers


@pytest.mark.parametrize("name", list(CONDITIONS))
def test_single_marks_are_read_under_realistic_conditions(name):
    key = samples.random_key(60, seed=hash(name) % 1000)
    data = samples.photograph(samples.marked_sheet(key, 60), **CONDITIONS[name])

    answers = _read(data, 60)

    correct = sum(a.detected == key[a.question] and a.status == "answered" for a in answers)
    assert correct == 60, f"{name}: {correct}/60 read correctly"


def test_recognition_accuracy_report(capsys):
    """Measures accuracy over every condition (printed with pytest -s)."""
    total = correct = flagged = wrong = 0
    for i, (name, kwargs) in enumerate(CONDITIONS.items()):
        key = samples.random_key(100, seed=100 + i)
        for a in _read(samples.photograph(samples.marked_sheet(key, 100), seed=i, **kwargs), 100):
            total += 1
            if a.status == "answered" and a.detected == key[a.question]:
                correct += 1
            elif a.status in ("uncertain", "multiple"):
                flagged += 1
            else:
                wrong += 1
    accuracy = correct / total
    with capsys.disabled():
        print(f"\nOMR accuracy: {correct}/{total} = {accuracy:.2%} correct, {flagged} flagged for review, {wrong} silently wrong")
    assert wrong == 0
    assert accuracy >= 0.99


def test_blank_answers_are_detected():
    key = {q: c for q, c in samples.random_key(30).items() if q % 3}
    answers = _read(samples.photograph(samples.marked_sheet(key, 30)), 30)
    for a in answers:
        if a.question in key:
            assert (a.status, a.detected) == ("answered", key[a.question])
        else:
            assert (a.status, a.detected) == ("blank", None)


def test_multiple_marks_are_flagged():
    answers = _read(samples.photograph(samples.marked_sheet({1: ["A", "C"], 2: "B"}, 5)), 5)
    assert answers[0].status == "multiple" and answers[0].detected is None
    assert answers[1].status == "answered" and answers[1].detected == "B"


def test_faint_and_partial_marks_are_flagged_not_guessed_silently():
    sheet = samples.marked_sheet({1: "B", 2: "C", 3: "D"}, 3, darkness={1: samples.FAINT}, partial={2})
    answers = _read(samples.photograph(sheet), 3)
    assert answers[0].status in ("uncertain", "blank")
    assert answers[1].status in ("uncertain", "answered")
    if answers[1].status == "answered":
        assert answers[1].detected == "C"
    assert answers[2].status == "answered" and answers[2].detected == "D"


def test_three_choice_exams_ignore_unused_bubbles():
    key = samples.random_key(20, choices=("A", "B", "C"))
    answers = _read(samples.photograph(samples.marked_sheet(key, 20, choices=("A", "B", "C"))), 20, choices=("A", "B", "C"))
    assert all(a.detected == key[a.question] for a in answers)


def test_scanned_pdf_is_supported():
    key = samples.random_key(25)
    answers = _read(samples.as_pdf(samples.marked_sheet(key, 25)), 25, mime="application/pdf")
    assert [a.detected for a in answers] == [key[q] for q in range(1, 26)]


def test_missing_corner_marker_fails_clearly():
    sheet = samples.marked_sheet({1: "A"}, 5)
    sheet[:200, :200] = 255  # top-left marker torn/cropped away
    with pytest.raises(processor.OmrError, match="corner markers|orientation"):
        _read(samples.photograph(sheet), 5)


def test_blank_page_is_rejected():
    page = np.full((1754, 1240), 250, dtype=np.uint8)
    ok, data = cv2.imencode(".jpg", page)
    with pytest.raises(processor.OmrError):
        _read(data.tobytes(), 5)


def test_low_resolution_image_is_rejected():
    data = samples.photograph(samples.marked_sheet({1: "A"}, 5), scale=0.45)
    with pytest.raises(processor.OmrError, match="resolution"):
        _read(data, 5)


def test_very_blurry_image_is_rejected():
    data = samples.photograph(samples.marked_sheet({1: "A"}, 5), blur=31, noise=0)
    with pytest.raises(processor.OmrError, match="blurry"):
        _read(data, 5)


def test_corrupt_file_is_rejected():
    with pytest.raises(processor.OmrError):
        _read(b"not an image", 5, mime="image/png")


def test_api_process_and_template():
    client = TestClient(app)
    key = samples.random_key(10)
    response = client.post(
        "/process",
        files={"file": ("sheet.jpg", samples.photograph(samples.marked_sheet(key, 10)), "image/jpeg")},
        data={"questions": "10", "choices": "A,B,C,D"},
    )
    assert response.status_code == 200
    body = response.json()
    assert [a["detected"] for a in body["answers"]] == [key[q] for q in range(1, 11)]
    assert body["processedImage"]

    failure = client.post("/process", files={"file": ("x.png", b"junk", "image/png")}, data={"questions": "10"})
    assert failure.status_code == 422 and failure.json()["success"] is False

    pdf = client.get("/template", params={"questions": 40, "choices": "A,B,C,D", "title": "Midterm"})
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
