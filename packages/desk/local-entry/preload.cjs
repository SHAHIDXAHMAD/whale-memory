const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {
  const heading = document.querySelector('#home h1')?.textContent
  ipcRenderer.send('liubai-entry:ready', {
    sandboxed: process.sandboxed === true,
    isolated: process.contextIsolated === true,
    home: heading === '海边的书桌'
  })
}, { once: true })
