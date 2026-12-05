#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/source"
ffmpeg -v error -f lavfi -i testsrc2=size=320x180:rate=24 -t 6 -c:v libx264 -threads 1 -g 48 -pix_fmt yuv420p -hls_segment_type fmp4 -hls_flags single_file -hls_time 2 -hls_list_size 0 "$work/source/index.m3u8"
kotlinc shared/src/main/kotlin/com/umovie/core/HlsCachePlan.kt tests/HlsCachePlanTest.kt -include-runtime -d "$work/test.jar"
java -jar "$work/test.jar" "$work"
ffmpeg -v error -i "$work/offline/index.m3u8" -f null -
echo 'PASS ffmpeg decoded reconstructed local HLS fixture (not the OkHttp download backend)'
