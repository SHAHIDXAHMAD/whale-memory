// 页面只拿到受信预加载注入的会话对象。页面不直接接触宿主 API、授权引用、
// 进入凭据、回合号、钥匙或测试管理面。没有受信桥时不落回浏览器业务库。
export function openTrustedSession() {
  const bridge = globalThis.blankDeskBridge
  if (!bridge || typeof bridge.openSession !== 'function') {
    return { async invoke() { return { ok: false, code: 'unavailable' } }, close() {} }
  }
  return bridge.openSession()
}
