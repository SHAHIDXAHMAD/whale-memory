export const CODES = Object.freeze({
  forbidden: 'forbidden',
  invalid: 'invalid',
  notFound: 'not_found',
  conflict: 'conflict',
  readRequired: 'read_required',
  inactive: 'inactive',
  operationConflict: 'operation_conflict',
  storageError: 'storage_error',
  // 主稿已写过，但回读无法确认是否就是这次内容：宁可未确认，也不报成功。
  commitUnknown: 'commit_unknown',
})

export const fail = (code) => ({ ok: false, code })
export const ok = (fields = {}) => ({ ok: true, ...fields })

export const storageError = (why) =>
  Object.assign(new Error(String(why || 'storage')), { code: CODES.storageError })
