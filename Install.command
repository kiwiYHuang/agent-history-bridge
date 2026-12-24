#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")"
for nodebin in node /Applications/{ChatGPT,Codex}.app/Contents/Resources/node /opt/homebrew/bin/node /usr/local/bin/node; do
  if command -v "$nodebin" >/dev/null 2>&1 || [ -x "$nodebin" ]; then
    if "$nodebin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
      exec "$nodebin" install.mjs "$@"
    fi
  fi
done
echo 'Node.js 24+ required. 请安装 Node.js 24 或以上版本。' >&2
exit 1
