"""Geometry of the standardized MinSU answer sheet.

The same constants are used to render the printable template and to read
scanned sheets, so the bubble positions always match.

Canonical sheet: A4 portrait rendered at 150 DPI (1240 x 1754 px).

* Four solid black square corner markers (fiducials) are used to locate the
  sheet and correct perspective / rotation.
* A small orientation mark sits to the right of the top-left marker; it is
  used to detect sheets that were scanned upside down.
* The grid holds 4 blocks of 25 slots (100 slots). A slot is either a section
  header band or one answer row. Sections (multiple choice, true/false,
  matching, identification, enumeration) decide each item's row format:
  - up to 4 choices -> one row of standard bubbles
  - 5..10 choices   -> several rows of at most 5 bubbles each
  - text sections   -> a write-in line, no bubbles
"""

from dataclasses import dataclass, field

DPI = 150
WIDTH = 1240
HEIGHT = 1754

MARKER_SIZE = 50
MARKER_MARGIN = 40
MARKER_CENTER_OFFSET = MARKER_MARGIN + MARKER_SIZE // 2  # 65

MARKER_CENTERS = (
    (MARKER_CENTER_OFFSET, MARKER_CENTER_OFFSET),  # top-left
    (WIDTH - MARKER_CENTER_OFFSET, MARKER_CENTER_OFFSET),  # top-right
    (WIDTH - MARKER_CENTER_OFFSET, HEIGHT - MARKER_CENTER_OFFSET),  # bottom-right
    (MARKER_CENTER_OFFSET, HEIGHT - MARKER_CENTER_OFFSET),  # bottom-left
)

ORIENTATION_MARK_SIZE = 22
ORIENTATION_MARK_CENTER = (MARKER_CENTER_OFFSET + 70, MARKER_CENTER_OFFSET)

MAX_QUESTIONS = 100
ROWS_PER_BLOCK = 25
BLOCKS = 4
MAX_SLOTS = ROWS_PER_BLOCK * BLOCKS
GRID_LEFT = 110
GRID_RIGHT = WIDTH - 110
GRID_TOP = 400
ROW_HEIGHT = 50
BLOCK_WIDTH = (GRID_RIGHT - GRID_LEFT) // BLOCKS  # 255
NUMBER_OFFSET_X = 18
FIRST_BUBBLE_OFFSET_X = 85
BUBBLE_SPACING = 44
BUBBLE_RADIUS = 14
# Tighter column used when a row carries five bubbles (e.g. matching A-E / F-J).
BUBBLE_SPACING_5 = 36
BUBBLE_RADIUS_5 = 12
# A question may carry at most this many bubbles per row.
MAX_CHOICES_PER_ROW = 5
# Only the inner part of each bubble is sampled so the printed outline is ignored.
SAMPLE_RADIUS = 9

ALL_CHOICES = ("A", "B", "C", "D")
MATCHING_CHOICES = ("A", "B", "C", "D", "E", "F", "G", "H", "I", "J")
TEXT_SECTION_TYPES = ("identification", "enumeration")
SECTION_CHOICES = {
    "true_false": ("A", "B"),
    "matching": MATCHING_CHOICES,
}
# Letters printed on the sheet instead of the stored letter (True/False shows
# T and F over the A and B positions, which is what the answer key stores).
SECTION_LABELS = {
    "true_false": {"A": "T", "B": "F"},
}


@dataclass(frozen=True)
class QuestionSpec:
    """What one numbered item looks like on the sheet."""

    number: int
    choices: tuple[str, ...]  # () for write-in (text) items
    labels: dict = field(default_factory=dict)  # stored letter -> printed label
    header: str | None = None  # section title printed as a band above this item
    text: bool = False  # write-in item, no bubbles


@dataclass(frozen=True)
class Slot:
    """One grid row: a section header band or an answer row."""

    index: int
    question: int | None  # None for header slots
    choices: tuple[str, ...]
    labels: dict
    title: str | None = None  # header title
    continuation: bool = False  # second+ row of the same question


@dataclass(frozen=True)
class Bubble:
    question: int
    choice: str
    x: int
    y: int


def validate_choices(choices: list[str]) -> list[str]:
    """Normalize and validate the exam's base choices (uniform sheets)."""
    base = [c.strip().upper() for c in choices if c.strip()]
    invalid = [c for c in base if c not in ALL_CHOICES]
    if invalid or len(base) < 2:
        raise ValueError("choices must be at least two of A, B, C, D")
    return base


def build_specs(question_count: int, choices: list[str], sections: list[dict] | None = None) -> list[QuestionSpec]:
    """Expand exam sections into per-question specs.

    `sections` entries carry title / type / items. Unknown or missing types
    fall back to the exam's base choices; text sections get write-in rows.
    """
    if not 1 <= question_count <= MAX_QUESTIONS:
        raise ValueError(f"question_count must be between 1 and {MAX_QUESTIONS}")
    base = tuple(validate_choices(choices))

    specs: list[QuestionSpec] = []
    q = 1
    for section in sections or []:
        items = int(section.get("items") or 0)
        sec_type = str(section.get("type") or "multiple_choice")
        title = str(section.get("title") or "")
        if sec_type in TEXT_SECTION_TYPES:
            section_choices, section_labels, text = (), {}, True
        else:
            section_choices = SECTION_CHOICES.get(sec_type, base)
            section_labels = SECTION_LABELS.get(sec_type, {})
            text = False
        for i in range(items):
            if q > question_count:
                break
            specs.append(
                QuestionSpec(q, section_choices, section_labels, title if i == 0 else None, text)
            )
            q += 1

    # Questions beyond the declared sections use the base choices (legacy exams).
    for question in range(q, question_count + 1):
        specs.append(QuestionSpec(question, base))
    return specs


def plan_slots(specs: list[QuestionSpec]) -> list[Slot]:
    """Lay out header bands and answer rows across the grid slots."""
    slots: list[Slot] = []
    for spec in specs:
        if spec.header:
            slots.append(Slot(len(slots), None, (), {}, title=spec.header))
        chunks = [
            spec.choices[i : i + MAX_CHOICES_PER_ROW]
            for i in range(0, len(spec.choices), MAX_CHOICES_PER_ROW)
        ]
        if not chunks:
            chunks = [()]  # write-in rows still consume a slot
        for i, chunk in enumerate(chunks):
            slots.append(Slot(len(slots), spec.number, tuple(chunk), spec.labels, continuation=i > 0))
    if len(slots) > MAX_SLOTS:
        raise ValueError(f"The exam needs {len(slots)} answer rows; a sheet fits at most {MAX_SLOTS}.")
    return slots


def slot_origin(slot_index: int) -> tuple[int, int]:
    """Top-left of the row for a slot index (headers and answers share slots)."""
    block, row = divmod(slot_index, ROWS_PER_BLOCK)
    return GRID_LEFT + block * BLOCK_WIDTH, GRID_TOP + row * ROW_HEIGHT


def bubble_spacing(choice_count: int) -> tuple[int, int]:
    """(spacing, radius) for a row carrying the given number of bubbles."""
    if choice_count >= MAX_CHOICES_PER_ROW:
        return BUBBLE_SPACING_5, BUBBLE_RADIUS_5
    return BUBBLE_SPACING, BUBBLE_RADIUS


def slot_bubbles(slot: Slot) -> list[Bubble]:
    left, top = slot_origin(slot.index)
    spacing, _ = bubble_spacing(len(slot.choices))
    cy = top + ROW_HEIGHT // 2
    return [
        Bubble(slot.question or 0, choice, left + FIRST_BUBBLE_OFFSET_X + i * spacing, cy)
        for i, choice in enumerate(slot.choices)
    ]


def bubbles(specs: list[QuestionSpec]) -> list[Bubble]:
    """Every bubble on the sheet, derived from the per-question specs."""
    return [
        bubble
        for slot in plan_slots(specs)
        if slot.question is not None
        for bubble in slot_bubbles(slot)
    ]


def question_origin(question: int) -> tuple[int, int]:
    """Top-left of the row for a 1-based question on a uniform (no sections) sheet."""
    index = question - 1
    block, row = divmod(index, ROWS_PER_BLOCK)
    return GRID_LEFT + block * BLOCK_WIDTH, GRID_TOP + row * ROW_HEIGHT


def bubble_center(question: int, choice: str) -> tuple[int, int]:
    """Position of one bubble on a uniform (no sections) sheet."""
    left, top = question_origin(question)
    position = ALL_CHOICES.index(choice)
    return left + FIRST_BUBBLE_OFFSET_X + position * BUBBLE_SPACING, top + ROW_HEIGHT // 2


# Optional student QR code (personalized sheets). Placed in the header, right
# side, clear of the corner markers and the answer grid.
QR_SIZE = 150
QR_LEFT = WIDTH - 110 - QR_SIZE  # 980
QR_TOP = 112
HEADER_LINE_RIGHT_WITH_QR = QR_LEFT - 30
