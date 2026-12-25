#!/usr/bin/env python3
"""Package the Compose Desktop app image into a portable green folder ZIP only.
Zip root contains the single folder: 优幕/ (优幕.exe, app/, runtime/ ...)."""
import os
import re
import zipfile
import sys
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
text = (ROOT / "desktopApp" / "build.gradle.kts").read_text(encoding="utf-8")
m = re.search(r'packageVersion\s*=\s*"([^"]+)"', text)
version = m.group(1) if m else "1.1.0"

app_parent = ROOT / "desktopApp" / "build" / "compose" / "binaries" / "main" / "app"
candidates = [p for p in app_parent.iterdir() if p.is_dir() and any(p.glob("*.exe"))]
if not candidates:
    raise SystemExit(f"No portable app folder with .exe found under {app_parent}")
src_dir = candidates[0]
print(f"Packaging folder: {src_dir} ({len(list(src_dir.rglob('*')))} entries)")

dist = ROOT / "dist"
dist.mkdir(exist_ok=True)
out = dist / f"YouMu-{version}-Windows-Green.zip"
top = src_dir.name  # 优幕

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for base, dirs, files in os.walk(src_dir):
        rel_dir = Path(base).relative_to(src_dir)
        for name in files:
            full = Path(base) / name
            arc = str(Path(top) / rel_dir / name).replace("\\", "/")
            zf.write(full, arc)

with zipfile.ZipFile(out, "r") as zf:
    names = zf.namelist()
    assert any(n.startswith(top + "/") and n.endswith(".exe") for n in names), "exe missing in zip"
    assert any(n.startswith(top + "/runtime/") for n in names), "runtime missing in zip"
print(f"Created {out.name}: {out.stat().st_size / 1048576:.1f} MB, {len(names)} files, root folder = {top}")
