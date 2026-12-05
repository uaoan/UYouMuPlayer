#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/source"
# Synthetic own-content key and IV, never fetched from an external service.
head -c 16 /dev/urandom > "$work/source/key.bin"
printf 'key.bin\n%s\n00000000000000000000000000000001\n' "$work/source/key.bin" > "$work/keyinfo"
ffmpeg -v error -f lavfi -i testsrc2=size=320x180:rate=24 -t 6 -c:v libx264 -threads 1 -g 48 -pix_fmt yuv420p -hls_key_info_file "$work/keyinfo" -hls_time 2 -hls_list_size 0 "$work/source/index.m3u8"
kotlinc shared/src/main/kotlin/com/umovie/core/HlsCachePlan.kt tests/HlsAes128PlanTest.kt -include-runtime -d "$work/test.jar"
java -jar "$work/test.jar" "$work"
ffmpeg -v error -allowed_extensions ALL -i "$work/offline/index.m3u8" -f null -
echo 'PASS FFmpeg decoded reconstructed authorized encrypted HLS fixture (not actual site or OkHttp task)'
