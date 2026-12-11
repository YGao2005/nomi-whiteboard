import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

PROTOTYPE = os.environ["LESSON_PROTOTYPE"]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent)
SIZES = {"1200": [1200, 800], "900": [900, 600]}
TYPED = "In front of the database"
MASKS = ".slidewrap, .slabel, .titlebar .right, .cap, .state, .face"
STATES = {
    "lesson-first-slide": ("talk", None),
    "dock-typing": ("type", "type"),
    "status-pill-drawing": ("writing", None),
    "dock-question-with-chips": ("choice", None),
    "status-pill-thinking": ("thinking", None),
    "tools-tray-open": ("talk", "tray"),
}


def rects(page):
    return page.evaluate(
        """(selector) => {
            const origin = document.getElementById('win').getBoundingClientRect();
            return Array.from(document.querySelectorAll(selector)).map((node) => {
                const box = node.getBoundingClientRect();
                return [box.x - origin.x, box.y - origin.y, box.width, box.height];
            }).filter((box) => box[2] > 0 && box[3] > 0);
        }""",
        MASKS,
    )


with sync_playwright() as playwright:
    browser = playwright.chromium.launch()
    page = browser.new_page(viewport={"width": 1700, "height": 1200}, device_scale_factor=2)
    for name, (state, action) in STATES.items():
        for size in SIZES:
            page.goto(f"file://{PROTOTYPE}#state={state}&size={size}&theme=light")
            page.wait_for_timeout(900)
            if action == "type":
                page.fill("textarea", TYPED)
            if action == "tray":
                page.locator("div.bar").nth(1).locator("button.t").last.click()
            page.wait_for_timeout(400)
            suffix = "" if size == "1200" else "-900"
            page.locator("#win").screenshot(path=str(OUT / f"{name}{suffix}.png"))
            (OUT / f"{name}{suffix}.json").write_text(json.dumps({"size": SIZES[size], "masks": rects(page)}, indent=1))
    browser.close()
