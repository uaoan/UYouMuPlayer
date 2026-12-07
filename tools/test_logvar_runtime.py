#!/usr/bin/env python3
"""Offline test of the real Kotlin installer with fixture JSON/HTTP facades; no network or third-party process."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
root=Path(__file__).resolve().parents[1]
with TemporaryDirectory() as d:
    jar=Path(d)/'test.jar'
    subprocess.run(['kotlinc',*map(str,(root/'tools/logvar_fixture').glob('*.kt')),str(root/'shared/src/main/kotlin/com/umovie/core/LogVarRuntime.kt'),'-nowarn','-include-runtime','-d',str(jar)],check=True)
    subprocess.run(['java','-jar',str(jar)],check=True)
