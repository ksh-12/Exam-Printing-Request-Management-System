"""Renders the printable standardized answer sheet (PNG image or PDF)."""

import dataclasses
import io

import cv2
import numpy as np

from PIL import Image, ImageDraw, ImageFont

from . import layout


def _font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    names = ("arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf") if bold else ("arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf")
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def _qr_image(text: str) -> Image.Image:
    """QR code (OpenCV encoder) scaled to QR_SIZE with a white quiet zone."""
    matrix = cv2.QRCodeEncoder.create().encode(text)
    if matrix is None or matrix.size == 0:
        raise ValueError("Could not encode the student QR code.")
    return Image.fromarray(matrix.astype(np.uint8)).resize((layout.QR_SIZE, layout.QR_SIZE), Image.NEAREST)


def render(question_count: int, choices: list[str], title: str = "", subtitle: str = "",
           student_number: str | None = None, student_name: str | None = None,
           labels: dict[str, str] | None = None, sections: list[dict] | None = None) -> Image.Image:
    specs = layout.build_specs(question_count, choices, sections)
    if labels:
        shown = {k.upper(): v for k, v in labels.items()}
        specs = [dataclasses.replace(s, labels={**s.labels, **{k: v for k, v in shown.items() if k in s.choices}}) for s in specs]
    slots = layout.plan_slots(specs)

    image = Image.new("L", (layout.WIDTH, layout.HEIGHT), 255)
    draw = ImageDraw.Draw(image)

    half = layout.MARKER_SIZE // 2
    for cx, cy in layout.MARKER_CENTERS:
        draw.rectangle((cx - half, cy - half, cx + half, cy + half), fill=0)

    ox, oy = layout.ORIENTATION_MARK_CENTER
    oh = layout.ORIENTATION_MARK_SIZE // 2
    draw.rectangle((ox - oh, oy - oh, ox + oh, oy + oh), fill=0)

    big, medium, small, tiny = _font(30), _font(22), _font(18), _font(11)
    header_font = _font(17, bold=True)
    draw.text((layout.WIDTH // 2, 140), title or "Examination Answer Sheet", font=big, fill=0, anchor="mm")
    if subtitle:
        draw.text((layout.WIDTH // 2, 180), subtitle, font=medium, fill=0, anchor="mm")

    line_right = layout.HEADER_LINE_RIGHT_WITH_QR if student_number else layout.GRID_RIGHT
    prefilled = (student_name or '', student_number or '', '')
    for i, label in enumerate(('Student Name:', 'Student ID:', 'Section:')):
        y = 225 + i * 40
        draw.text((layout.GRID_LEFT, y), label, font=medium, fill=0)
        draw.line((layout.GRID_LEFT + 170, y + 26, line_right, y + 26), fill=0, width=2)
        if prefilled[i]:
            draw.text((layout.GRID_LEFT + 180, y), prefilled[i][:48], font=medium, fill=0)

    if student_number:
        image.paste(_qr_image(student_number), (layout.QR_LEFT, layout.QR_TOP))

    draw.text(
        (layout.GRID_LEFT, 345),
        "Shade ONE bubble completely per item using a dark pen or pencil. Write answers on the lines provided.",
        font=small,
        fill=0,
    )

    # Light separator on top of every block column actually used.
    blocks_used = (slots[-1].index // layout.ROWS_PER_BLOCK) + 1 if slots else 0
    for block in range(blocks_used):
        left = layout.GRID_LEFT + block * layout.BLOCK_WIDTH
        draw.line((left + 5, layout.GRID_TOP - 2, left + layout.BLOCK_WIDTH - 15, layout.GRID_TOP - 2), fill=160, width=1)

    for slot in slots:
        left, top = layout.slot_origin(slot.index)
        cy = top + layout.ROW_HEIGHT // 2
        if slot.question is None:
            # Section header band.
            draw.rounded_rectangle(
                (left + 5, top + 7, left + layout.BLOCK_WIDTH - 15, top + layout.ROW_HEIGHT - 7),
                radius=6,
                fill=226,
            )
            draw.text((left + 16, cy), slot.title or "", font=header_font, fill=30, anchor="lm")
            continue

        number = "»" if slot.continuation else f"{slot.question}."
        draw.text((left + layout.NUMBER_OFFSET_X, cy), number, font=medium, fill=0, anchor="lm")

        if not slot.choices:
            # Write-in item: a ruled line instead of bubbles.
            draw.line((left + layout.FIRST_BUBBLE_OFFSET_X, top + layout.ROW_HEIGHT - 14,
                       left + layout.BLOCK_WIDTH - 22, top + layout.ROW_HEIGHT - 14), fill=0, width=2)
            continue

        _, radius = layout.bubble_spacing(len(slot.choices))
        for bubble in layout.slot_bubbles(slot):
            shown = slot.labels.get(bubble.choice, bubble.choice)
            draw.text((bubble.x, top + 7), shown, font=tiny, fill=0, anchor="mm")
            draw.ellipse((bubble.x - radius, bubble.y - radius, bubble.x + radius, bubble.y + radius), outline=0, width=2)

    draw.text(
        (layout.WIDTH // 2, layout.HEIGHT - 65),
        "MinSU Business Center · Exam Checker standard sheet · keep the four corner squares visible",
        font=small,
        fill=90,
        anchor="mm",
    )
    return image


def render_pdf(question_count: int, choices: list[str], title: str = "", subtitle: str = "",
               students: list[tuple[str, str]] | None = None, labels: dict[str, str] | None = None,
               sections: list[dict] | None = None) -> bytes:
    """Blank sheet, or one personalized page (name, ID, QR) per student."""
    pages = [
        render(question_count, choices, title, subtitle, number, name, labels, sections).convert("RGB")
        for number, name in (students or [(None, None)])
    ]
    buffer = io.BytesIO()
    pages[0].save(buffer, format="PDF", resolution=layout.DPI, save_all=True, append_images=pages[1:])
    return buffer.getvalue()
