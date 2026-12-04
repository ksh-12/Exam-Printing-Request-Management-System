"""Renders marked demo answer sheets from demo_sheets.json for Laravel seeding.

The images are drawn with the same renderer the OMR tests use, so they go
through the real recognition pipeline when the demo seeder runs.

Usage (from omr-service directory):
    .venv/Scripts/python demo_sheets.py --out ../laravel-api/storage/app/demo-sheets
"""

import argparse
import json
import sys
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tests import samples  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--spec", default=str(Path(__file__).with_name("demo_sheets.json")))
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    spec = json.loads(Path(args.spec).read_text())
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    choices = tuple(spec["choices"])
    for sheet in spec["sheets"]:
        marks = {int(q): v for q, v in sheet["marks"].items()}
        image = samples.marked_sheet(
            marks,
            spec["questions"],
            choices=choices,
            darkness={int(q): samples.FAINT for q in sheet.get("faint", [])},
            partial={int(q) for q in sheet.get("partial", [])},
        )
        data = samples.photograph(image, **sheet.get("photo", {}))
        (out / sheet["file"]).write_bytes(data)
        print(f"wrote {sheet['file']}")

    (out / "key.json").write_text(json.dumps({"key": spec["key"], "questions": spec["questions"], "choices": spec["choices"]}, indent=2))
    print("wrote key.json")


if __name__ == "__main__":
    main()
