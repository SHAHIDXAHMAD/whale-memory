import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { vault } from './core/vault.mjs'
import { provisionLease } from './lease.mjs'
import { Scheduler } from './scheduler.mjs'
import { createPersistentTrust } from './host-trust.mjs'
import { entryA, toolsA, introA } from './entry-a.mjs'
import { digestJSON, sha256 } from './contracts.mjs'

export function createHostEnvironment({ base }) {
  if (!path.isAbsolute(base)) throw TypeError('absolute base required')
  fs.mkdirSync(base, { recursive: true })
  const paths = {
    root: path.join(base, 'data'),
    control: path.join(base, 'trust'),
    replica: path.join(base, 'spare'),
  }
  const configFile = path.join(base, 'fixture-environment.json')
  let cfg
  if (fs.existsSync(configFile)) {
    const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'))
    if (saved?.version !== 1 || saved.scope !== 'synthetic-host-stage-a' ||
        saved.root !== paths.root || saved.control !== paths.control || saved.replica !== paths.replica ||
        typeof saved.key !== 'string' || Buffer.from(saved.key, 'base64').length !== 32) {
      throw Error('invalid fixture environment')
    }
    cfg = { ...paths, key: Buffer.from(saved.key, 'base64'), scope: saved.scope }
  } else {
    cfg = { ...paths, key: randomBytes(32), scope: 'synthetic-host-stage-a' }
    vault(cfg).provision()
    provisionLease(cfg.control)
    fs.writeFileSync(configFile, JSON.stringify({
      version: 1, ...paths, scope: cfg.scope, key: cfg.key.toString('base64'),
    }), { mode: 0o600 })
  }
  const clock = {
    get wall() { return Date.now() },
    get mono() { return performance.now() },
  }
  const hooks = []
  const activeChildren = new Map()
  const trustDir = path.join(base, 'control-plane')
  const trust = createPersistentTrust(trustDir)
  const { registry, authority } = trust
  const grants = new Map()
  const evidenceDir = path.join(base, 'evidence')
  fs.mkdirSync(evidenceDir, { recursive: true })
  const expectedEnvironment = digestJSON({
    root: cfg.root, control: cfg.control, replica: cfg.replica,
    keyGeneration: 'synthetic-host-key-gen-1',
  })
  const scheduler = new Scheduler({
    dir: path.join(base, 'sched'),
    grants: registry,
    authority,
    now: () => clock.wall,
    mono: () => clock.mono,
    onEvent(event) {
      if (['closing', 'unresolved'].includes(event.state) && activeChildren.has(event.slotId)) {
        try { activeChildren.get(event.slotId).stop() } catch {}
      }
      for (const hook of hooks) { try { hook(event) } catch {} }
    },
    expectedToolsDigest: digestJSON(toolsA),
    expectedEntryDigest: sha256(entryA()),
    expectedEnvironment,
  })
  trust.activate()
  let closed = false
  const env = {
    base, cfg, clock, registry, authority, grants, scheduler, hooks, activeChildren, trustDir,
    evidenceDir,
    harnessEvidence: path.join(evidenceDir, 'harness.jsonl'),
    opsEvidence: path.join(evidenceDir, 'ops.jsonl'),
    batchKey: randomBytes(32),
    toolsDigest: digestJSON(toolsA),
    entryDigest: sha256(entryA()),
    promptDigest: sha256(introA),
    expectedEnvironment,
    advance() { throw Error('real_clock_only') },
    advanceTo() { throw Error('real_clock_only') },
    now() { return Date.now() },
    issueGrant(overrides = {}) {
      if (closed) throw Error('stale fixture owner')
      const now = Date.now()
      const record = {
        scope: cfg.scope,
        subject: 'synthetic-host-subject',
        authGeneration: 'synthetic-host-auth-1',
        environment: {
          root: cfg.root, control: cfg.control, replica: cfg.replica,
          keyGeneration: 'synthetic-host-key-gen-1',
        },
        window: { from: now, until: now + 60_000 },
        maxOpportunities: 10,
        route: {
          id: 'synthetic-host-route', provider: 'local-synthetic', model: 'fixture',
          kind: 'synthetic', toolsDigest: digestJSON(toolsA), entryDigest: sha256(entryA()),
          promptDigest: sha256(introA),
        },
        budget: { maxRounds: 8, maxActions: 8, maxWallMs: 5_000 },
        disclosureVersion: 'synthetic-host-d1',
        ...overrides,
      }
      record.route = {
        ...record.route, provider: 'local-synthetic', model: 'fixture', kind: 'synthetic',
      }
      const ref = registry.issue(record)
      grants.set(ref, registry.get(ref))
      return ref
    },
    close() {
      if (closed) return
      closed = true
      scheduler.close()
      trust.close()
    },
  }
  return env
}
