import { sealedSwitch } from './visibility.js'
export function readOnlyOptions(opts) {
  if (sealedSwitch(opts.includeSealed)) throw new Error('includeSealed is unavailable for this read-only view')
  return { ...opts, mark: false, includeSealed: false }
}
