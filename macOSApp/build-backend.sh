#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${JAVA_HOME:=$(/usr/libexec/java_home -v 17)}"; export JAVA_HOME
command -v gradle >/dev/null || { echo 'Install Gradle 8.x and JDK 17 first.' >&2; exit 1; }
gradle -p backend --no-daemon installDist
rm -rf BackendBundle
mkdir -p BackendBundle
cp -R backend/build/install/youmu-macos-core/lib BackendBundle/lib
"$JAVA_HOME/bin/jlink" --add-modules java.se,java.desktop,java.naming,java.sql,jdk.unsupported,jdk.crypto.ec,jdk.zipfs,java.net.http --strip-debug --no-header-files --no-man-pages --output BackendBundle/runtime
