#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
kotlinc shared/src/main/kotlin/com/umovie/core/DownloadTaskPolicy.kt tests/DownloadTaskPolicyTest.kt -include-runtime -d "$work/test.jar"
java -jar "$work/test.jar"
