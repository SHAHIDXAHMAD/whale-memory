whale-desk 书桌 MCP · 一键接入
================================

先装 Node.js 24 LTS：https://nodejs.org/

Windows：双击「Windows-双击运行.cmd」
macOS：双击「macOS-双击运行.command」（被拦就右键 > 打开）
Linux：在本目录运行  node setup.mjs

它会：
  1. 把书桌装到  ~/.whale-memory/desk-app（不用管理员权限）
  2. 试启动一次，确认能用
  3. 登记到本机已装的 Claude Desktop、Claude Code、Cursor、Windsurf、Codex CLI
     （改配置前先备份成 .bak-whale-desk-时间）
  4. 其他客户端（Cherry Studio、VS Code 等）：把 ~/.whale-memory/desk-app/mcp-config.json
     里的内容填进它的 MCP 设置

完成后完全退出并重开客户端，对它说「看看书桌现在的状态」试试。
书桌数据在 ~/.whale-memory/desk。
撤销登记：node setup.mjs --remove（数据和程序都留着）

MCP 客户端能看到它请求的标题和正文，请用你信任的客户端。


whale-desk MCP · one-click setup
--------------------------------
Install Node.js 24 LTS first: https://nodejs.org/
Windows: double-click "Windows-双击运行.cmd". macOS: double-click "macOS-双击运行.command"
(if blocked: right-click > Open). Linux: run  node setup.mjs  in this folder.

It installs whale-desk into ~/.whale-memory/desk-app, starts it once to check it works,
and registers it with Claude Desktop, Claude Code, Cursor, Windsurf and Codex CLI when found
(configs are backed up first). For other clients, copy the entry from
~/.whale-memory/desk-app/mcp-config.json. Restart your client afterwards.
Undo: node setup.mjs --remove (keeps data and program).
