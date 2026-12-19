# whale-memory

**给 AI 角色写她自己的过去。** 当时怎么想、后来怎么改——旧看法不会被覆盖，改主意只往后追加。

她昨天读了一章书，今天改变了看法。她还能翻回昨天的自己吗？这个项目就是为了让这个"能"字成立。

[中文](README.md) · [English](README.en.md) · [English docs](docs/en/README.md)

**先读项目愿景：[我们想为她留下什么](VISION.md)（[English](VISION.en.md)）**：两条生活线、连续与改意、自由与隐私、证据边界，以及仍未回答的问题。

[![Public examples](https://github.com/firefly1office/whale-memory/actions/workflows/check.yml/badge.svg)](https://github.com/firefly1office/whale-memory/actions/workflows/check.yml)

## 接到你的 AI 客户端

需要 [Node.js](https://nodejs.org/) 20 或更新版本。不用 clone，不用密钥，记忆只存在你自己的电脑上。

**支持 MCP 的客户端**（Claude Desktop、Cursor、Cherry Studio 等）：新增一个 MCP 服务器，连接类型选 stdio，填：

| 栏 | 填什么 |
| --- | --- |
| 命令 | `npx` |
| 参数 | `-y` 和 `whale-memory-mcp`（每行一个） |

或者在 JSON 配置里粘贴：

```json
{
  "mcpServers": {
    "whale-memory": { "command": "npx", "args": ["-y", "whale-memory-mcp"] }
  }
}
```

Claude Code 一行就够：

```sh
claude mcp add whale-memory -- npx -y whale-memory-mcp
```

**想用 HTTP 连接**：先在终端里起服务，它会打印要填的地址和令牌：

```sh
npx -y whale-memory-mcp --http 7777
```

客户端里连接类型选 HTTP，地址填 `http://127.0.0.1:7777/mcp`，请求头填 `Authorization: Bearer <打印出来的令牌>`。服务只听本机，别的电脑连不上。

**记忆存在哪**：默认在你的用户目录下（Windows 是 `%USERPROFILE%\.whale-memory\data`，macOS 和 Linux 是 `~/.whale-memory/data`）。想换地方，在参数末尾加 `--data` 和一个文件夹的完整路径。**别把记忆放在程序文件夹里**，升级时删掉旧程序会连记忆一起删掉。

从源码压缩包接、接本机模型、Windows 上 `npx` 起不来怎么办，见 [接到你的客户端](docs/connect-zh.md)。

## 30 秒看看它在做什么

```sh
npx -p whale-memory-core whale-demo
```

它会当场写一条经历、过两天改主意，然后让「现在的她」和「翻回那天的她」各回答一次。演示只用一个临时目录，结束就删掉。

![同一条读书手记，后来改了主意](docs/assets/demo.gif)

## 它记的是什么

一条经历分两层：`then` 是当时写下的，写下就固定；`later` 是后来的想法，只往后加。

```json
{ "day": "2026-11-14",
  "then": { "text": "读到社办门口那段", "thought": "再不说就真的没牵扯了" },
  "later": [{ "at": "2026-11-15T09:12:00Z", "thought": "现在觉得，他是在护着朋友" }] }
```

![当时的想法保留，后来的想法接在后面](docs/assets/then-later.png)

所以你可以问她「当时怎么想的」，也可以问「后来怎么看」，两个答案各有出处。你还可以翻回某一天：只看那天之前写下的，之后的都看不见。

## 它不做什么

- **不做用户画像。** 记的是她的经历，不是你的档案。
- **不猜。** 查不到就说查不到，不确定就说不确定。
- **不主动提她封存的、没说出口的。** 封存是「不再提起」，不是删除；真要删，有专门的擦除。
  0.43 起封存**默认就挡**：所有读取口（读列表、点名读、召回、书、回顾、未完事项、联想、关联事实）默认都看不到她**现在**封存着的经历，
  翻回以前某一天也一样，解封后恢复；别的记录上指向它的出处、联想一起去掉，不留「有一件封存了的事」这种占位，也不说封存了几件。
  确实要看全量（备份、导出、迁移、体检，或她自己要翻），读取时传 `{ includeSealed: true, reason: '写明用途' }`，不给 `reason` 会报错（`includeSealed` 只认布尔值）。
  存储以 JSONL 为准；旧的 `dualWrite: false` 已删除。目录里有 SQLite 库时，默认 file 读取也会先核两边的封存历史，分叉就拒绝。
- **不把想象当成发生过。** 她想象的以后（盼的、怕的）放在单独的抽屉里，不会自己出现，也不能拿来证明哪件事发生过（0.40 起，默认关；见[宿主边界](docs/host-boundary-zh.md)第四节）。

## 查以前的对话（实验层）

要回答以前的事、要原话和时间时，用 MCP 工具 `memory_search`，或者库里的 `searchMemory(dir, query, { allows, limit, maxChars, asOf, lang })`。它按对话分组，从旧到新给出最相关的原文。实验层：名字和参数都可能改，要用请锁定版本。

- `status`：`ok` 都放下了；`partial` 有没放下的，可以把 `maxChars` 调大再查；`none` 这次没找到，别编。
- **保证**：封存的、撤回的、引用了看不见的经历的，都不出现；`memory_search` 只交出会话范围内的记录；库读不出来时整次报错，不当成查空。
- **不保证**：会话链只在宿主照约定写了 `then.refs` 时才挡住同一会话后面的经历，更早经历上后来追加的后记、别的会话里的复述都挡不住；同一服务器上的其它读工具不按会话键过滤；重复行带的旧 id 上的后记会随身份合并进来；耗时是一条侧信道。
- `allows` 必填，同步返回 true / false：只有一段对话的宿主传 `() => true`，一个库装几段对话的宿主按会话键自己判。经历带会话键、MCP 服务器又没开 `--owner true` 时，`memory_search` 什么都查不到。
- 预算按语言分。英文默认 32000 字：先放各段对话里跟问题对上的记录，再用剩下的预算优先把最相关的那段对话补全，然后补其余对话里用户说的话；字数不够时仍会省略一部分。中文默认 16000 字，装法不变，等中文端到端评测。MCP 最多 64000，想要更短就显式传 `maxChars`。LongMemEval 开发集上，英文默认答对 224/252（同批强基线 223），以前的默认（16000 字）是 206/252，都是两次平均；这些数还没在留出的题上确认。中文同样的字数要多用不少 token。
- 回看某一天时，按记录的 `at` 截，显示的是宿主写的 `state.at`，可能晚于 `asOf`。
- 报错代码 `SEARCH_ARG_INVALID`（本机服务回 400）、`SEARCH_STORE_BUSY`（503，带 `Retry-After`）、`SEARCH_BACKEND_UNSUPPORTED` / `SEARCH_STORE_UNREADABLE` / `SEARCH_INTERNAL`（500）、`SEARCH_ALLOWS_INVALID`（只在库函数里）。细节见 [MCP 适配器](adapters/mcp/README.md#查以前的对话memory_search实验层)。

## 在代码里用

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 在 JavaScript 里直接读写 | `npm install whale-memory-core`（包名带 `-core`；npm 上不带 `-core` 的 `whale-memory` 是别人的包），先看 [30 分钟教程](docs/tutorial.md) |
| 用命令行读写 | `npx -y -p whale-memory-core whale-memory` 统一入口，或仓库里的 `node adapters/cli/memory-cli.mjs` |
| 让 Python 或别的常驻进程调用 | [本机服务](adapters/http/README.md)，附零依赖的 [Python 客户端](adapters/python/whale_memory_http.py) |
| 先跑一个能用的宿主 | [80 行参考宿主](examples/reference-host/host.mjs) |
| 让她有自己的预约、私有书桌与版本化创作 | [留白书桌架构](packages/desk/README.md)（`whale-desk`）：调度、授权、加密版本库、交互写者、页面与 Electron 壳；Node 22.13+，0.2.x 架构预览，AGPL-3.0-only；[她的自由契约](packages/desk/AUTONOMY.md) |
| 接到 DSH | [DSH skill 和安装说明](examples/dsh-plugin/dsh-whale-memory/README.md) |
| 把「她」接到你自己的宿主 | [接入指南](docs/integrate-zh.md)、[v1 契约](docs/contract-v1-zh.md) |

## 文档

全部文档按用途分好了类：[文档目录](docs/README.md)。最常用的几篇：

- [接到你的客户端](docs/connect-zh.md)：表单、JSON、HTTP、本机模型、常见问题
- [30 分钟教程](docs/tutorial.md)：写下、想起、改主意、第二天醒来
- [容易踩的坑](docs/pitfalls.md) · [上限与不保证](docs/limits.md) · [效果和局限](docs/eval.md)
- [分层记忆](docs/layered-recall-zh.md)：分清「当时怎么想」和「后来怎么想」
- [用本机模型核对召回](docs/local-recall-zh.md)
- 备份、恢复演练、体检：`npx -y -p whale-memory-core whale-memory backup` / `restore-check` / `doctor`，见 [规模与观测](docs/scale-zh.md)

评测数据、实验过程和复盘在 [docs/reports/](docs/reports/README.md)。

## 效果和局限

- **不编**：问不存在的细节，答「没有记录」；在虚构的评测语料上，编造率是 0。
- **字面检索有上限**：不用模型时，「换了人」「把计划说成做过」这类相近的事很难分开。对误召敏感的场景，可以接一个本机模型来把关（见 [接到你的客户端](docs/connect-zh.md)）。
- **单写者**：同一份记忆最好只由一个程序写；明文存储，靠你自己的电脑权限保护。

它能保证什么、不能保证什么，见 [效果和局限](docs/eval.md)；原始数字在 [docs/reports/](docs/reports/README.md)。

## 检查

```sh
npm test      # 全部测试
npm run check # 语法、测试、隐私金丝雀、评测闸门
npm run check:desk # 额外检查 whale-desk（需要 Node 22.13+，推荐 Node 24）
```

本仓库采用 [MIT 许可证](LICENSE)；`packages/desk` 是独立书桌包，采用 [AGPL-3.0-only](packages/desk/LICENSE)，不改变其他包的授权。参与贡献前请读 [CONTRIBUTING.md](CONTRIBUTING.md)；变更见 [CHANGELOG.md](CHANGELOG.md)；隐私与安全问题见 [SECURITY.md](SECURITY.md)。
