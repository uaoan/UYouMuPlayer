#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
S=shared/src/main/kotlin/com/umovie/core
kotlinc "$S/LanWire.kt" "$S/LanCachePolicy.kt" tests/LanWireTest.kt -include-runtime -d "$TMP/test.jar"
java -jar "$TMP/test.jar"
