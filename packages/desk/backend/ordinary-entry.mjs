// 阶段 A 施工：普通入口的固定受理结果。
// 不返回是否有稿、私有凭据、槽位编号、原因细节或核验结果；不是模型工具。
export function createOrdinaryEntry(scheduler) {
  const verdict = (ok) => (ok ? { accepted: true } : { accepted: false })
  return Object.freeze({
    requestSchedule(grantRef, window, requestKey) {
      const r = scheduler.schedule(grantRef, window, requestKey)
      return verdict(r.ok === true)
    },
    requestRevise(slotRef, expectedSeq, window, requestKey) {
      const r = scheduler.revise(slotRef, expectedSeq, window, requestKey)
      return verdict(r.ok === true)
    },
    requestStop(target, reason, requestKey) {
      const r = scheduler.stop(target, reason, requestKey)
      return verdict(r.ok === true)
    },
    // 进入凭据由受信入口/夹具签发；普通入口只回受理，不泄露内部对象。
    requestEnter(slotRef, proof) {
      const r = scheduler.enter(slotRef, proof)
      return verdict(r.result === 'accepted')
    },
  })
}
