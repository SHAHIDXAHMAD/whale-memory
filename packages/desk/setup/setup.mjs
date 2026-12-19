#!/usr/bin/env node
// One-click setup for whale-desk-mcp.
//
// 1. Installs whale-desk into ~/.whale-memory/desk-app (no global install, no admin rights).
// 2. Starts the MCP server once and lists its tools, so a broken install shows up here
//    instead of inside a chat client.
// 3. Registers the server with the MCP clients found on this computer:
//    Claude Desktop, Claude Code, Cursor, Windsurf, Codex CLI.
//    Every JSON config it touches is backed up first; a config it cannot parse is left alone.
// 4. Writes mcp-config.json next to the install for any other client.
//
//   node setup.mjs            install and register
//   node setup.mjs --yes      same, without the confirmation prompt
//   node setup.mjs --remove   unregister from the clients (data and install stay)

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { spawn, spawnSync } from 'node:child_process'

const PKG = 'whale-desk'
const PKG_VERSION = '0.2.0'
const NAME = 'whale-desk'
const MIN_NODE = [22, 13]

const argv = process.argv.slice(2)
const REMOVE = argv.includes('--remove')
const YES = argv.includes('--yes') || argv.includes('-y')
const WIN = process.platform === 'win32'
const MAC = process.platform === 'darwin'

const home = os.homedir()
const appDir = path.join(home, '.whale-memory', 'desk-app')
const dataDir = path.resolve(process.env.WHALE_DESK_DATA || path.join(home, '.whale-memory', 'desk'))
const entry = path.join(appDir, 'node_modules', PKG, 'mcp.mjs')
const server = { command: process.execPath, args: [entry, '--data', dataDir] }

const say = (zh, en) => console.log(en === undefined ? zh : zh + '\n  ' + en)
const ok = (zh, en) => say('  ✓ ' + zh, en)
const warn = (zh, en) => say('  ! ' + zh, en)
const die = (zh, en) => { say('\n✗ ' + zh, en); process.exit(1) }

// ---------- helpers ----------

function quoteWin(a) {
  return /^[\w\-.:\\/=@]+$/.test(a) ? a : '"' + a.replace(/"/g, '""') + '"'
}

// Run a CLI that may be a .exe or a .cmd shim. Paths are quoted for cmd.exe on Windows.
function run(cmd, args, opts = {}) {
  const base = { encoding: 'utf8', timeout: 120000, ...opts }
  if (!WIN) return spawnSync(cmd, args, base)
  const direct = spawnSync(cmd, args, base)
  if (!direct.error) return direct
  return spawnSync([cmd, ...args].map(quoteWin).join(' '), { ...base, shell: true })
}

function has(cmd) {
  const r = run(cmd, ['--version'], { timeout: 30000 })
  return !r.error && r.status === 0
}

function stamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

function readJson(file) {
  if (!fs.existsSync(file)) return { ok: true, value: {} }
  let text = fs.readFileSync(file, 'utf8')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  if (!text.trim()) return { ok: true, value: {} }
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false }
    return { ok: true, value }
  } catch { return { ok: false } }
}

// ---------- clients ----------

function jsonClients() {
  const list = []
  const claudeDirs = []
  if (WIN) {
    if (process.env.APPDATA) claudeDirs.push(path.join(process.env.APPDATA, 'Claude'))
    // Microsoft Store build keeps its config in a virtualized folder.
    const pkgs = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Packages')
    if (pkgs && fs.existsSync(pkgs)) {
      for (const d of fs.readdirSync(pkgs)) {
        if (/^Claude_/i.test(d)) claudeDirs.push(path.join(pkgs, d, 'LocalCache', 'Roaming', 'Claude'))
      }
    }
  } else if (MAC) {
    claudeDirs.push(path.join(home, 'Library', 'Application Support', 'Claude'))
  } else {
    claudeDirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Claude'))
  }
  for (const d of claudeDirs) list.push({ label: 'Claude Desktop', dir: d, file: path.join(d, 'claude_desktop_config.json') })
  list.push({ label: 'Cursor', dir: path.join(home, '.cursor'), file: path.join(home, '.cursor', 'mcp.json') })
  list.push({ label: 'Windsurf', dir: path.join(home, '.codeium', 'windsurf'), file: path.join(home, '.codeium', 'windsurf', 'mcp_config.json') })
  return list.filter((c) => fs.existsSync(c.dir))
}

function cliClients() {
  const list = []
  if (has('claude')) {
    list.push({
      label: 'Claude Code',
      add: () => {
        run('claude', ['mcp', 'remove', '-s', 'user', NAME])
        return run('claude', ['mcp', 'add', '-s', 'user', NAME, '--', server.command, ...server.args])
      },
      remove: () => run('claude', ['mcp', 'remove', '-s', 'user', NAME]),
    })
  }
  if (has('codex')) {
    list.push({
      label: 'Codex CLI',
      add: () => {
        run('codex', ['mcp', 'remove', NAME])
        return run('codex', ['mcp', 'add', NAME, '--', server.command, ...server.args])
      },
      remove: () => run('codex', ['mcp', 'remove', NAME]),
    })
  }
  return list
}

function editJson(client, mutate) {
  const read = readJson(client.file)
  if (!read.ok) {
    warn(`${client.label}：${client.file} 不是能读懂的 JSON，没有改它，请手动${REMOVE ? '删掉 whale-desk 一项' : '加入（见 mcp-config.json）'}`,
      `${client.label}: could not parse ${client.file}; left it unchanged. ${REMOVE ? 'Remove the whale-desk entry' : 'Add the server (see mcp-config.json)'} by hand.`)
    return false
  }
  const cfg = read.value
  if (cfg.mcpServers !== undefined && (typeof cfg.mcpServers !== 'object' || cfg.mcpServers === null || Array.isArray(cfg.mcpServers))) {
    warn(`${client.label}：mcpServers 格式不对，没有改`, `${client.label}: "mcpServers" is not an object; left it unchanged.`)
    return false
  }
  const changed = mutate(cfg)
  if (!changed) return true
  if (fs.existsSync(client.file)) fs.copyFileSync(client.file, client.file + '.bak-' + NAME + '-' + stamp())
  fs.writeFileSync(client.file, JSON.stringify(cfg, null, 2) + '\n')
  return true
}

// ---------- install and smoke test ----------

function npmInvocation() {
  const dir = path.dirname(process.execPath)
  for (const cli of [
    path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]) {
    if (fs.existsSync(cli)) return { cmd: process.execPath, pre: [cli] }
  }
  return { cmd: 'npm', pre: [] }
}

function install() {
  fs.mkdirSync(appDir, { recursive: true })
  const pj = path.join(appDir, 'package.json')
  if (!fs.existsSync(pj)) fs.writeFileSync(pj, JSON.stringify({ name: 'whale-desk-local', private: true }, null, 2) + '\n')
  const npm = npmInvocation()
  // No path arguments: the install location comes from cwd, so nothing needs shell quoting.
  const r = run(npm.cmd, [...npm.pre, 'install', `${PKG}@${PKG_VERSION}`, '--no-audit', '--no-fund', '--loglevel=error'],
    { cwd: appDir, stdio: 'inherit', timeout: 600000 })
  if (r.error || r.status !== 0 || !fs.existsSync(entry)) {
    die('安装失败。网络慢的话可以先换国内源再重试：npm config set registry https://registry.npmmirror.com',
      'Install failed. Check your network or npm registry, then run this again.')
  }
}

function smokeTest() {
  return new Promise((resolve) => {
    const child = spawn(server.command, server.args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const finish = (result) => { clearTimeout(timer); child.kill(); resolve(result) }
    const timer = setTimeout(() => finish({ ok: false, why: 'timeout' }), 20000)
    child.on('error', (e) => finish({ ok: false, why: e.message }))
    child.on('exit', (code) => finish({ ok: false, why: 'exited ' + code + ' ' + err.trim().split('\n').pop() }))
    child.stderr.on('data', (d) => { err += d })
    child.stdout.on('data', (d) => {
      out += d
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        let msg
        try { msg = JSON.parse(line) } catch { continue }
        if (msg.id === 1) {
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
        }
        if (msg.id === 2) finish({ ok: Array.isArray(msg.result?.tools), tools: msg.result?.tools?.length || 0 })
      }
      out = out.slice(out.lastIndexOf('\n') + 1)
    })
    child.stdin.write(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'whale-desk-setup', version: PKG_VERSION } },
    }) + '\n')
  })
}

async function confirm(lines) {
  console.log(lines.join('\n'))
  if (YES || !process.stdin.isTTY) return
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  await new Promise((r) => rl.question('\n按回车继续，Ctrl+C 取消 / Press Enter to continue, Ctrl+C to cancel ', r))
  rl.close()
}

// ---------- main ----------

const [maj, min] = process.versions.node.split('.').map(Number)
if (maj < MIN_NODE[0] || (maj === MIN_NODE[0] && min < MIN_NODE[1])) {
  die(`Node.js 版本太旧（${process.versions.node}），需要 22.13 或更新，推荐 24 LTS：https://nodejs.org/`,
    `Node.js ${process.versions.node} is too old. Install 22.13+ (24 LTS recommended): https://nodejs.org/`)
}

const jsons = jsonClients()
const clis = cliClients()

if (REMOVE) {
  say('\n从 MCP 客户端里移除 whale-desk / Removing whale-desk from MCP clients')
  for (const c of jsons) {
    const done = editJson(c, (cfg) => {
      if (!cfg.mcpServers || !(NAME in cfg.mcpServers)) return false
      delete cfg.mcpServers[NAME]
      return true
    })
    if (done) ok(c.label + '：' + c.file)
  }
  for (const c of clis) { c.remove(); ok(c.label) }
  say(`\n书桌数据还在 ${dataDir}，程序在 ${appDir}；不要了可以自己删。`,
    `Desk data is kept in ${dataDir} and the program in ${appDir}. Delete them yourself if you no longer need them.`)
  process.exit(0)
}

const found = [...jsons.map((c) => c.label), ...clis.map((c) => c.label)]
await confirm([
  '',
  `whale-desk ${PKG_VERSION} 一键接入 / one-click MCP setup`,
  '',
  `  程序装到 / install to:   ${appDir}`,
  `  书桌数据 / desk data:    ${dataDir}`,
  `  登记到 / register with:  ${found.length ? [...new Set(found)].join(', ') : '（没找到已装的客户端 / no known client found）'}`,
  '  改客户端配置前会先备份 / client configs are backed up before editing.',
])

say('\n[1/3] 安装 / Installing ' + PKG + '@' + PKG_VERSION)
install()
ok('已安装 / installed')

say('\n[2/3] 试启动一次 / Starting the server once')
const smoke = await smokeTest()
if (!smoke.ok) die('书桌服务起不来：' + smoke.why, 'The server did not start: ' + smoke.why)
ok(`能启动，${smoke.tools} 个工具 / starts, ${smoke.tools} tools`)

say('\n[3/3] 登记到客户端 / Registering with clients')
const snippet = { mcpServers: { [NAME]: server } }
const snippetFile = path.join(appDir, 'mcp-config.json')
fs.writeFileSync(snippetFile, JSON.stringify(snippet, null, 2) + '\n')
const registered = []
for (const c of jsons) {
  const done = editJson(c, (cfg) => {
    cfg.mcpServers = cfg.mcpServers || {}
    cfg.mcpServers[NAME] = server
    return true
  })
  if (done) { ok(c.label + '：' + c.file); registered.push(c.label) }
}
for (const c of clis) {
  const r = c.add()
  if (!r.error && r.status === 0) { ok(c.label); registered.push(c.label) }
  else warn(`${c.label} 登记失败，可手动运行 / failed, run by hand:`, [c.label === 'Claude Code' ? 'claude mcp add -s user' : 'codex mcp add', NAME, '--', server.command, ...server.args].map(quoteWin).join(' '))
}

say('\n完成 / Done.')
if (registered.length) {
  say(`  完全退出并重新打开 ${[...new Set(registered)].join('、')}，就能用书桌的工具了。可以对它说「看看书桌现在的状态」。`,
    `Quit and reopen ${[...new Set(registered)].join(', ')}, then ask it to "check the desk status".`)
}
say(`  其他支持 MCP 的客户端（Cherry Studio、VS Code、LM Studio 等）：把 ${snippetFile} 里的内容填进它的 MCP 设置。`,
  `Other MCP clients: copy the server entry from ${snippetFile} into their MCP settings.`)
say('  换了 Node.js 版本或挪了用户目录，重新运行一次本脚本即可。 / Rerun this after changing Node.js versions.')
