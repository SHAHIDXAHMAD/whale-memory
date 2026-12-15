// 留白书桌 · 前端正式接线隔离候选：真实隔离宿主内的测试管理入口。
// 页面通道永远走 adapter.*；这里的 openFixture 只由测试宿主启动器调用，
// 不注册为模型工具或聊天指令，也不在页面桥中暴露。
import { openFrontFixture } from './interactive-host.mjs'

const ID = 'front-desk-wiring-fixture'
let context = null
let active = false
let fixture = null

function setup(ctx) {
  if (ctx.id !== ID || ctx.bundled) throw Error('isolated fixture only')
  context = ctx
}
function activate() {
  if (!context) throw Error('not initialized')
  active = true
}
function closeFixture() {
  const current = fixture
  fixture = null
  return current?.close() ?? Promise.resolve()
}
function deactivate() {
  active = false
  void closeFixture().catch(() => {})
}
function dispose() {
  deactivate()
  context = null
}
function openFixture(options = {}) {
  if (!active || !context || fixture) throw Error('inactive or already open')
  const { restoreBase, ...rest } = options ?? {}
  fixture = openFrontFixture({ context, restoreBase, options: rest })
  return fixture
}

export default Object.freeze({ setup, activate, deactivate, dispose, openFixture })
