import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
export const PLUGIN_ID = 'front-desk-wiring-fixture'

const topFiles = ['plugin.json', 'index.mjs', 'interactive-host.mjs', 'interactive-child.mjs']

export function installCandidate(extensionRoot) {
  if (!path.isAbsolute(extensionRoot)) throw TypeError('absolute extension root required')
  const plugins = path.join(extensionRoot, 'plugins')
  const target = path.join(plugins, PLUGIN_ID)
  if (fs.existsSync(target)) throw Error('candidate target already exists')
  fs.mkdirSync(plugins, { recursive: true })
  fs.mkdirSync(target)
  for (const name of topFiles) fs.copyFileSync(path.join(here, name), path.join(target, name))
  fs.cpSync(path.join(here, 'backend'), path.join(target, 'backend'), { recursive: true })
  return target
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2]
  if (!root) throw Error('usage: node install-candidate.mjs <absolute-isolated-extension-root>')
  console.log(installCandidate(path.resolve(root)))
}
