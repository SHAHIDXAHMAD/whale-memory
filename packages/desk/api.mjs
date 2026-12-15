export { privateDesk } from './backend/desk.mjs'
export { Scheduler, createScheduler } from './backend/scheduler.mjs'
export { createGrantRegistry, createEntryAuthority, environmentDigest, grantDigest } from './backend/grants.mjs'
export { createExecutionGuard } from './backend/execution-guard.mjs'
export { createGateway } from './backend/gateway.mjs'
export { createEvidence } from './backend/evidence.mjs'
export { createHostEnvironment } from './backend/host-environment.mjs'
export { createPersistentTrust, createGrantExecutionGuard } from './backend/host-trust.mjs'
export { createOrdinaryEntry } from './backend/ordinary-entry.mjs'
export { provisionLease, acquire } from './backend/lease.mjs'
export { vault } from './backend/core/vault.mjs'
export { seal, unseal } from './backend/core/seal.js'
export * as workspace from './backend/core/workspace.js'
export { readClosedVault, snapshotRelevantFiles, snapshotTree, vaultFiles } from './backend/read-only.mjs'
export { verifySealed } from './backend/verifier.mjs'
export { createInteractiveFixture, openFrontFixture } from './interactive-host.mjs'
export {
  createEnvironment, scheduleSlot, offerSlot, issueProof, enterSlot, reopenScheduler,
  runOpportunity, startPrivateChild, seedItems, stageOnlyWrite, buildOperations, verify,
  classify, snapshotState, snapshotValue, grantOf, schedulerLabels, invokeVerifier,
} from './backend/harness.mjs'
