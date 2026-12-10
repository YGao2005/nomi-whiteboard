import io
import json
import os
import shutil
import time
from pathlib import Path

from board_lesson import until, START, asked, fresh, go, play, reveal_all, settle_lane, window, answer
from PIL import Image, ImageCms
from proof import click, elements, press, state, wait_for

NAME = "lesson_reference"
TITLE = "Lesson page reference pictures for the web parity work"
NOT_CHECKED = ["Everything: this run only captures pictures for the hosted web page."]
OUT = Path(os.environ.get("LESSON_REFERENCE_OUT", "lesson-reference"))
FRAME = (60, 60, 1280, 800)


def lesson():
    return state().get("board", {}).get("lesson", {})


def keep(p, name, caption):
    p.step(name, caption, window="main", check=None, facts={"lesson": {k: lesson().get(k) for k in ("lane", "stage", "caption")}})
    OUT.mkdir(parents=True, exist_ok=True)
    picture = Image.open(p.out / f"raw-{p.section_id}-{name}.png")
    profile = ImageCms.ImageCmsProfile(io.BytesIO(picture.info["icc_profile"]))
    ImageCms.profileToProfile(picture.convert("RGB"), profile, ImageCms.createProfile("sRGB"),
                              renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC).save(OUT / f"{name}.png")
    shutil.copy(p.out / f"ax-{p.section_id}-{name}.json", OUT / f"{name}.ax.json")
    (OUT / f"{name}.state.json").write_text(json.dumps(state().get("board", {}), indent=1, default=str))


def begin(label):
    fresh(label)
    window(FRAME)
    go("board/lesson/quit", 0.3)


def states(p):
    p.section("states", "Reference states", "Pictures for the web parity work.", "Hidden copy, replayed `caching` deck")
    begin("ref")
    go("board/lesson/panel?open=1", 0.8)
    keep(p, "start", "The Start a lesson panel.")
    go("board/lesson/panel?open=0", 0.3)
    go(START, 1.0)
    s = settle_lane()
    keep(p, "lesson-first-slide", "First slide, first question.")
    until(lambda s: "engine/silence" in s.get("timers", {}), 8)
    go("board/lesson/tick?ms=25000", 0.6)
    print("CHIPS0", lesson().get("chips"), flush=True)
    keep(p, "dock-question-with-chips", "The hint chip after silence.")
    go("board/lesson/type?text=In%20front%20of%20the%20database&focus=0", 0.6)
    keep(p, "dock-typing", "Typing an answer.")
    go("board/lesson/type?text=", 0.3)
    go("board/lesson/clock?manual=1", 0.2)
    answer()
    time.sleep(0.15)
    print("LANE", lesson().get("lane"), lesson().get("chips"), flush=True)
    keep(p, "status-pill-drawing", "Nomi is drawing.")
    go("board/lesson/clock?manual=0", 0.2)
    s = reveal_all()
    print("CHIPS1", s.get("chips"), flush=True)
    answer()
    s = reveal_all()
    print("CHIPS2", s.get("chips"), s.get("lane"), flush=True)
    chips = s.get("chips")
    keep(p, "lesson-two-slides", "Two slides.")
    press("More tools")
    time.sleep(0.6)
    keep(p, "tools-tray-open", "More tools tray open.")
    press("More tools")
    time.sleep(0.4)
    press("Board menu")
    time.sleep(0.6)
    keep(p, "menu-open", "Board menu open.")
    go("board/key?k=esc", 0.4)
    go("board/lesson/control?name=end", 0.8)
    keep(p, "lesson-ended", "Lesson ended.")


SECTIONS = [states]
