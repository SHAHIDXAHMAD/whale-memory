import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { coast } from './coast.mjs'
const url = (name) => new URL(name, import.meta.url)
const read = (name) => fs.readFileSync(url(name), 'utf8')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

function checkBaseline() {
  const lock = JSON.parse(read('baseline-lock.json'))
  for (const [copyRel, info] of Object.entries(lock.files)) {
    const copyDigest = sha(fs.readFileSync(url(copyRel), 'utf8').replace(/\r\n?/g, '\n'))
    if (copyDigest !== info.sha256) throw Error('Backend copy differs from its locked hash: ' + copyRel)
  }
}

checkBaseline()
const code = ['bridge.mjs', 'ui.mjs'].map((name) => read(name).replace(/^export /gm, '')).join('\n')
const html = read('page.html').replace('/*STYLE*/', () => read('style.css'))
  .replace('<!--SCENE-->', coast)
  .replace('/*CODE*/', () => code + '\nmountDesk(openTrustedSession)\n')
if (process.argv.includes('--check')) {
  const normalize = (value) => value.replace(/\r\n?/g, '\n')
  if (normalize(html) !== normalize(read('留白书桌.html'))) throw Error('成品与源码不同')
} else fs.writeFileSync(url('留白书桌.html'), html)
