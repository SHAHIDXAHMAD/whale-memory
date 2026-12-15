export async function createExecutionGuard(config) {
  if (!config.trustDir) {
    return {
      check: () => true,
      async run(_expected, fn) { return fn() },
      close() {},
    }
  }
  const { createGrantExecutionGuard } = await import('./host-trust.mjs')
  return createGrantExecutionGuard(config.trustDir, config.seed.grantRef, config.schedulerFile)
}
