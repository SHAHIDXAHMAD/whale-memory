export interface DeskWindow {
  from: number
  until: number
}

export interface DeskScriptAction {
  id: string
  action: string
  args?: Record<string, unknown>
}

export interface DeskEnvironment {
  base: string
  now(): number
  advance(ms: number): number
  advanceTo(ms: number): number
  issueGrant(overrides?: Record<string, unknown>): string
  close(): void
  [key: string]: unknown
}

export interface VerificationResult {
  verdict: 'match' | 'mismatch' | 'indeterminate' | string
  reasons?: string[]
  counts?: Record<string, number>
  [key: string]: unknown
}

export declare function createEnvironment(options?: { t0?: number; scope?: string }): DeskEnvironment
export declare function runOpportunity(env: DeskEnvironment, options: {
  grantRef: string
  window: DeskWindow
  script: DeskScriptAction[]
  requestKey?: string
  timeoutMs?: number
  [key: string]: unknown
}): Promise<Record<string, any>>
export declare function buildOperations(env: DeskEnvironment, script: DeskScriptAction[], effects: unknown, options?: { includeUnconfirmed?: boolean }): unknown[]
export declare function verify(env: DeskEnvironment, options: { before: unknown; operations: unknown[]; timeoutMs?: number }): Promise<VerificationResult>
export declare function createHostEnvironment(options: { base: string }): DeskEnvironment
export declare function createInteractiveFixture(options: { env: DeskEnvironment; options?: Record<string, unknown> }): Record<string, any>
export declare function openFrontFixture(options: { context: unknown; restoreBase?: string; options?: Record<string, unknown> }): Record<string, any>
export declare function readClosedVault(options: Record<string, unknown>): unknown
export declare function verifySealed(options: Record<string, unknown>): VerificationResult
export declare const workspace: Record<string, (...args: any[]) => any>
export declare const Scheduler: new (...args: any[]) => any
export declare const privateDesk: (...args: any[]) => any
export declare const vault: (...args: any[]) => any
export declare const seal: (...args: any[]) => any
export declare const unseal: (...args: any[]) => any
