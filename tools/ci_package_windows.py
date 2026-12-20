#!/usr/bin/env python3
"""GitHub Actions helper for Windows packaging (runs on windows-latest).

Mirrors tools/package_windows.ps1 + tools/build_single_setup.ps1 + tools/build_portable_exe.ps1,
but builds the tar.xz payloads with Python's tarfile/lzma so that the Chinese top-level folder
name (优幕) never goes through ANSI command-line encoding.

Outputs in dist/:
  优幕-<ver>-Windows免安装版.zip        (portable folder, zipped)
  优幕-<ver>-Windows安装向导.exe        (stub + payload.tar.xz + trailer, magic YMYSFX01)
  优幕-<ver>-Windows绿色版.exe          (stub + payload.tar.xz + trailer, magic YMGREEN1)
"""
import os
import re
import shutil
import struct
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
WORK = ROOT / "installerApp" / "build" / "sfx"
CSC = r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
APP_FOLDER = "优幕"


def read_version() -> str:
    text = (ROOT / "desktopApp" / "build.gradle.kts").read_text(encoding="utf-8")
    m = re.search(r'packageVersion\s*=\s*"([^"]+)"', text)
    if not m:
        raise SystemExit("cannot read packageVersion from desktopApp/build.gradle.kts")
    return m.group(1)


def zip_portable(src_dir: Path, zip_path: Path) -> None:
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for base, dirs, files in os.walk(src_dir):
            rel_dir = Path(base).relative_to(src_dir)
            for name in files:
                full = Path(base) / name
                arc = str(Path(APP_FOLDER) / rel_dir / name).replace("\\", "/")
                zf.write(full, arc)
    print(f"portable zip: {zip_path.name} {zip_path.stat().st_size / 1048576:.1f} MB")


def make_payload(tar_path: Path, entries) -> int:
    if tar_path.exists():
        tar_path.unlink()
    with tarfile.open(tar_path, "w:xz", format=tarfile.PAX_FORMAT) as tf:
        for arcname, path in entries:
            tf.add(str(path), arcname=arcname, recursive=True)
    size = tar_path.stat().st_size
    print(f"payload: {tar_path.name} {size / 1048576:.1f} MB")
    return size


def compile_stub(source: Path, out: Path) -> None:
    icon = ROOT / "desktopApp" / "src" / "main" / "resources" / "youmu.ico"
    manifest = ROOT / "tools" / "sfx" / "Stub.manifest"
    cmd = [
        CSC, "/nologo", "/target:winexe", "/platform:anycpu", "/codepage:65001", "/optimize+",
        f"/out:{out}", f"/win32icon:{icon}", f"/win32manifest:{manifest}",
        "/r:System.dll", "/r:System.Drawing.dll", "/r:System.Windows.Forms.dll", str(source),
    ]
    subprocess.run(cmd, check=True)
    if not out.exists():
        raise SystemExit(f"stub compile failed: {out}")


def attach(stub: Path, payload: Path, out: Path, magic: bytes) -> None:
    if out.exists():
        out.unlink()
    stub_len = stub.stat().st_size
    payload_len = payload.stat().st_size
    with open(out, "wb") as w, open(stub, "rb") as s, open(payload, "rb") as p:
        shutil.copyfileobj(s, w, 1024 * 1024)
        shutil.copyfileobj(p, w, 1024 * 1024)
        w.write(magic + struct.pack("<qq", stub_len, payload_len))
    # read back trailer for integrity
    with open(out, "rb") as r:
        r.seek(-24, os.SEEK_END)
        tail = r.read(24)
    if tail[:8] != magic or struct.unpack("<qq", tail[8:]) != (stub_len, payload_len):
        raise SystemExit("sfx trailer verification failed")
    print(f"sfx: {out.name} {out.stat().st_size / 1048576:.1f} MB")


def main() -> int:
    version = read_version()
    image = ROOT / "desktopApp" / "build" / "compose" / "binaries" / "main" / "app" / APP_FOLDER
    wizard = ROOT / "installerApp" / "build" / "libs" / "installer.jar"
    java_bin = Path(os.environ["JAVA_HOME"]) / "bin"
    for required in (image, wizard, java_bin / "java.exe", java_bin / "javaw.exe"):
        if not required.exists():
            raise SystemExit(f"missing prerequisite: {required}")
    DIST.mkdir(exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)

    # 1) Portable folder zip (green edition, folder layout).
    zip_portable(image, DIST / f"优幕-{version}-Windows免安装版.zip")

    # 2) Single-file installer wizard: 优幕/ + java.exe + javaw.exe + installer.jar
    setup_payload = WORK / "payload-setup.tar.xz"
    size = make_payload(setup_payload, [
        (APP_FOLDER, image),
        ("java.exe", java_bin / "java.exe"),
        ("javaw.exe", java_bin / "javaw.exe"),
        ("installer.jar", wizard),
    ])
    del size
    setup_stub = WORK / "stub-setup.exe"
    compile_stub(ROOT / "tools" / "sfx" / "Stub.cs", setup_stub)
    attach(setup_stub, setup_payload, DIST / f"优幕-{version}-Windows安装向导.exe", b"YMYSFX01")

    # 3) Single-file green EXE: 优幕/ only.
    green_payload = WORK / "payload-green.tar.xz"
    make_payload(green_payload, [(APP_FOLDER, image)])
    green_stub = WORK / "stub-green.exe"
    compile_stub(ROOT / "tools" / "sfx" / "GreenStub.cs", green_stub)
    attach(green_stub, green_payload, DIST / f"优幕-{version}-Windows绿色版.exe", b"YMGREEN1")

    print("done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())