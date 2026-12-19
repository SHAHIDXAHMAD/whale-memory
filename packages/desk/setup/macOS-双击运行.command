#!/bin/bash
# Double-click in Finder. If macOS blocks it: right-click > Open.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  # Terminal windows opened from Finder may miss Homebrew / nvm paths.
  for p in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin"; do
    [ -x "$p/node" ] && export PATH="$p:$PATH"
  done
  [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi
if ! command -v node >/dev/null 2>&1; then
  echo
  echo "没找到 Node.js。请先安装 Node.js 24 LTS，装好后再双击本文件。"
  echo "Node.js not found. Install Node.js 24 LTS, then double-click this file again."
  echo "https://nodejs.org/"
  command -v open >/dev/null 2>&1 && open "https://nodejs.org/"
  read -r -p "按回车关闭 / Press Enter to close " _
  exit 1
fi
node ./setup.mjs "$@"
echo
read -r -p "按回车关闭 / Press Enter to close " _
