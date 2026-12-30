"""The browser files as they are on disk: the vendored library and what the main app loads."""

import hashlib
import re
from pathlib import Path

STATIC = Path(__file__).resolve().parents[1] / "src" / "orberad_xr" / "static"
THREE_SHA256 = "08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7"
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]""")


def test_vendored_three_is_pinned():
    data = (STATIC / "vendor" / "three.module.min.js").read_bytes()
    assert len(data) == 691648
    assert hashlib.sha256(data).hexdigest() == THREE_SHA256
    assert "MIT" in (STATIC / "vendor" / "three-LICENSE.txt").read_text()


def test_the_entry_of_the_main_app_loads_nothing_of_the_headset():
    # the headset page and three.js are big: the main app only links to them
    assert IMPORT.findall((STATIC / "app.js").read_text()) == []
