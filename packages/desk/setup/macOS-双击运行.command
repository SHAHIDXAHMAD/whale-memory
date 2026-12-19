#!/bin/bash
# Double-click in Finder. If macOS blocks it: right-click > Open.
cd "$(dirname "$0")" || exit 1
# Is this node new enough (22.13+)?
node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' >/dev/null 2>&1 </dev/null; }
NODE=""
if command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then NODE="$(command -v node)"; fi
# Terminal windows opened from Finder may not have the PATH your shell profile sets up.
if [ -z "$NODE" ]; then
  for p in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin" "$HOME/.asdf/shims" "$HOME/.nodenv/shims" \
           "$HOME/.local/share/fnm/aliases/default/bin" "$HOME/Library/Application Support/fnm/aliases/default/bin"; do
    if [ -x "$p/node" ] && node_ok "$p/node"; then NODE="$p/node"; break; fi
  done
fi
if [ -z "$NODE" ]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  if [ -s "$NVM_DIR/nvm.sh" ]; then
    . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 </dev/null
    if command -v node >/dev/null 2>&1 && node_ok "$(command -v node)"; then NODE="$(command -v node)"; fi
  fi
fi
if [ -z "$NODE" ]; then
  echo
  echo "没找到 22.13 或更新的 Node.js。请安装 Node.js 24 LTS，装好后再双击本文件。"
  echo "No Node.js 22.13+ found. Install Node.js 24 LTS, then double-click this file again."
  echo "也可以在能用 node 的终端里进入本目录运行：node setup.mjs"
  echo "Or run  node setup.mjs  in this folder from a terminal where node works."
  echo "https://nodejs.org/"
  command -v open >/dev/null 2>&1 && open "https://nodejs.org/"
  read -r -p "按回车关闭 / Press Enter to close " _
  exit 1
fi
"$NODE" ./setup.mjs "$@"
rc=$?
echo
read -r -p "按回车关闭 / Press Enter to close " _
exit $rc
