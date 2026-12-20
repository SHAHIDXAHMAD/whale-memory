# whale-desk 变更记录

## [Unreleased]

### Added

- `setup/`：一键接入包（Release 资产 `whale-desk-setup-<版本>.zip`，不进 npm 包）。Windows/macOS 双击即可：把书桌装到 `~/.whale-memory/desk-app`，试启动一次，再登记到本机已装的 Claude Desktop、Claude Code、Cursor、Windsurf、Codex CLI；改配置前先备份，`--remove` 撤销登记、保留数据。接入包版本跟随它安装的 whale-desk 版本。

### Documentation

- MCP 接入指南（`mcp-zh.md`、`mcp.md`）补「不用 npx：用 node 直接启动」：从 npm 安装或从源码直接 `node mcp.mjs`，附客户端配置写法；说明 Release 页 Source code 压缩包里根目录的版本号属于 whale-memory-core（#3）。

## [0.2.0] - 2026-12-16

### Added

- `whale-desk-mcp`：新增本地 stdio MCP 服务，提供 `desk_status`、`desk_wait`、预约/撤回、作品列表/读取/新建/增版/状态、只读核验和 `desk_noop` 共 11 个工具。支持 `--data` 跨重启恢复、幂等操作号、合成宿主夹具与中英客户端配置；明确 MCP 客户端可见内容和正式身份/持钥边界。
- `mcp-verify.mjs`：真实 stdio 子进程验收握手、工具表、预约、等待、写作、幂等重试、增版、撤回、只读核验和重启恢复。

## [0.1.0] - 2026-12-15

### Added

- 首个架构预览版：调度与授权、加密版本化工作区、执行守卫、只读核验、交互适配层、私有写者、浏览器页面、Electron 壳和参考宿主入口。
- `AUTONOMY.md` 与可执行自由回归，明确不出现、`noop`、拒绝、沉默、改主意、撤回和私有空间是默认权利。
