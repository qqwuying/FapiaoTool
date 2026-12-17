#!/bin/bash
# 用已打好的 .app 生成 DMG。
# 之所以不直接用 electron-builder 的 dmg target：本机 app-builder 二进制缺失时该步骤会卡住，
# 而 hdiutil 是系统自带工具，行为稳定。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version")"
APP="release/mac-arm64/FapiaoTool.app"
STAGE="$(mktemp -d)"
DMG="release/FapiaoTool-${VERSION}-arm64.dmg"

if [ ! -d "$APP" ]; then
  echo "缺少 $APP，请先执行 electron-builder --mac dir" >&2
  exit 1
fi

# 精简语言包后包内容变了，必须重新做一次 ad-hoc 签名，否则 Gatekeeper 会提示"已损坏"
codesign --force --deep --sign "${SIGN_ID:--}" --timestamp=none "$APP" 2>/dev/null
codesign --verify --deep --strict "$APP"

cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"

rm -f "$DMG"
hdiutil create -volname "FapiaoTool" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null 2>&1
rm -rf "$STAGE"

echo "已生成：${DMG}（$(du -h "$DMG" | cut -f1)）"
