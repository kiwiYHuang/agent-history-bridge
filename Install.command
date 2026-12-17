#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")"
bash history/scripts/launch.sh help >/dev/null
dest="$HOME/.agents/skills/history"
mkdir -p "$HOME/.agents/skills"
if [[ -e "$dest" || -L "$dest" ]]; then
  if [[ -L "$dest" || ! -f "$dest/.history-bridge" ]]; then
    echo "已有其他同名 Skill，未覆盖 $dest"; exit 1
  fi
fi
mkdir -p "$dest"
cp -R history/. "$dest/"
echo '已安装。在 Codex 输入 $history ui 打开界面，或用 $history show 查看列表'
