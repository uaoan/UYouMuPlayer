#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
clang --target=wasm32 -O3 -nostdlib -fno-builtin -Wl,--no-entry -Wl,--export=enhance -Wl,--export=__heap_base -Wl,--export-memory -Wl,--initial-memory=131072 tools/enhance.c -o ui/enhance.wasm
python3 - <<'PY'
from pathlib import Path
import base64
b=base64.b64encode(Path('ui/enhance.wasm').read_bytes()).decode()
Path('ui/enhance-wasm.js').write_text('/* Generated from tools/enhance.c; no network dependency. */\nvar EnhanceWasmBytes="'+b+'";\n')
PY
