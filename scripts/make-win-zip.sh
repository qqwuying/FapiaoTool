#!/bin/bash
# 把 win-unpacked 打成免安装的 zip 包。
# 之所以不走 NSIS installer：本机无法从 GitHub 下载 nsis/7zip 工具链，
# 而 zip 用系统自带的 zip 命令即可完成，产物解压后双击 FapiaoTool.exe 就能用。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version")"
SRC="release/win-unpacked"
OUT="release/FapiaoTool-${VERSION}-win-x64.zip"

if [ ! -f "$SRC/FapiaoTool.exe" ]; then
  echo "缺少 $SRC/FapiaoTool.exe，请先执行 electron-builder --win dir --x64" >&2
  exit 1
fi

STAGE="$(mktemp -d)"
cp -R "$SRC" "$STAGE/FapiaoTool"
rm -f "$OUT"
(cd "$STAGE" && zip -r -q -y "$ROOT/$OUT" FapiaoTool)
rm -rf "$STAGE"

echo "已生成：${OUT}（$(du -h "$OUT" | cut -f1)）"
