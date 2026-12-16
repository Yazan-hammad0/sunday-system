#!/usr/bin/env python3
"""Stamp a new version so installed apps pick up the change.

Usage: python3 release.py "One line on what's new, shown to users in the update card."
Then commit and push. Run it for every change to the app, however small.
A new plan file in plans/ alone needs no release: plans are fetched fresh whenever the phone is online.
"""
import hashlib, re, sys, pathlib
root = pathlib.Path(__file__).parent
news = (sys.argv[1] if len(sys.argv) > 1 else "Small fixes and improvements.").replace('"', "'")
files = ["index.html", "css/app.css", "manifest.webmanifest",
         "js/config.js", "js/backend.js", "js/store.js", "js/app.js"]
STAMP = r'var SUNDAY_VERSION = "[^"]*", SUNDAY_NEWS = "[^"]*";'
shell = (root / "js/shell.js").read_text(encoding="utf-8")
h = hashlib.sha1()
for f in files: h.update((root / f).read_bytes())
h.update(re.sub(STAMP, "", shell).encode()); h.update(news.encode())
sw = (root / "sw.js").read_text(encoding="utf-8")
h.update(re.sub(r'const VERSION = "[^"]*";', "", sw).encode())
ver = h.hexdigest()[:10]
shell = re.sub(STAMP, f'var SUNDAY_VERSION = "{ver}", SUNDAY_NEWS = "{news}";', shell, count=1)
(root / "js/shell.js").write_text(shell, encoding="utf-8")
sw = re.sub(r'const VERSION = "[^"]*";', f'const VERSION = "{ver}";', sw, count=1)
(root / "sw.js").write_text(sw, encoding="utf-8")
print("version", ver)
