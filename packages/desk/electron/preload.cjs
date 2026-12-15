const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('blankDeskBridge', {
  openSession() {
    let tokenPromise = null
    let closed = false
    const token = () => {
      if (closed) return Promise.resolve(null)
      tokenPromise ??= ipcRenderer.invoke('front-desk:open')
      return tokenPromise
    }
    return Object.freeze({
      async invoke(name, args = {}) {
        if (closed) return { ok: false, code: 'page_expired' }
        const value = await token()
        if (!value) return { ok: false, code: 'page_expired' }
        return ipcRenderer.invoke('front-desk:invoke', { token: value, name, args })
      },
      close() {
        if (closed) return Promise.resolve()
        closed = true
        if (!tokenPromise) return Promise.resolve()
        return tokenPromise
          .then((value) => value ? ipcRenderer.invoke('front-desk:close', { token: value }) : undefined)
          .catch(() => undefined)
      },
    })
  },
})
