// 测试夹具：核验子进程超时，用于验证 harness 的超时兜底计数。
setInterval(() => {}, 1000)
process.on('message', () => {})
