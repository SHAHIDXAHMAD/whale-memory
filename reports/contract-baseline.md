# 记忆库契约一致性基线

这组检查针对同一份虚构记忆。展示和召回按严格口径检查；整库备份与纯计数不要求过滤封存。
失败分为「新提的底线」「实际展示路径泄漏」「纯函数的调用前提」「时间参数一致性」「契约升级」。普通失败与已知 todo 分开列出。

| 判据 | 结果 | 不通过的入口、类别与原因 |
| --- | --- | --- |
| C1a | 不通过（todo） | 已知 todo：<br>【新提的底线】selfExperience.renderTwoPart / zh：模板替她使用第一人称（packages/core/lib/self-experience.js:1322-1363,1374-1460）<br>【新提的底线】selfExperience.renderTwoPart / en：模板替她使用第一人称（packages/core/lib/self-experience.js:1322-1363,1374-1460）<br>【新提的底线】selfMemory.renderBlock / fixed：默认标题替她使用第一人称（packages/core/lib/self-memory.js:16-26,42-70）<br>【新提的底线】injection.surface / fixed：注入复用第一人称模板（packages/core/lib/injection.js:97-100）<br>【新提的底线】renderHitsForContext / zh：预算渲染复用第一人称模板（packages/core/lib/context-budget.js:11-14）<br>【新提的底线】renderHitsForContext / en：预算渲染复用第一人称模板（packages/core/lib/context-budget.js:11-14）<br>【新提的底线】activeMemory.createActiveMemory(wake) / fixed：自动递记忆的标签替她使用第一人称（packages/core/lib/active-memory.js:27-46）<br>【新提的底线】activeMemory.createActiveMemory(message) / fixed：message 分支的想法与感受标签替她使用第一人称（packages/core/lib/active-memory.js:27-46）<br>【新提的底线】selfSettings.save 系统生成的经历 / fixed：设置修改自动写入“我把自己的设置改了”（packages/core/lib/self-settings.js:47-55）<br>【新提的底线】CUE_HINT_LINE 经 injection.surface / fixed：线索提示整句使用“我好像有点印象”（packages/core/lib/cue-table.js:23；injection.js:94-100） |
| C1b | 不通过（todo） | 已知 todo：<br>【新提的底线】factStore.renderFactsLine / zh：模板把系统选出的事实说成她记得（packages/core/lib/fact-store.js:109-123,314-326）<br>【新提的底线】factStore.renderFactsLine / en：模板把系统选出的事实说成她记得（packages/core/lib/fact-store.js:109-123,314-326）<br>【新提的底线】renderTwoPart 命中较早后记 / zh：命中非最新后记会输出“这次想起它，是因为后来写过”（packages/core/lib/self-experience.js:1322-1363,1374-1460）<br>【新提的底线】renderTwoPart 命中较早后记 / en：命中非最新后记会输出“这次想起它，是因为后来写过”（packages/core/lib/self-experience.js:1322-1363,1374-1460）<br>【新提的底线】CUE_HINT_LINE 经 injection.surface / fixed：线索提示把系统查表说成“我好像有点印象” |
| C1c | 不通过（todo） | 已知 todo：<br>【新提的底线】CUE_HINT_LINE 经 injection.surface / fixed：设计方明确整句同时属于替她拟台词（packages/core/lib/cue-table.js:23） |
| C2a | 通过 | — |
| C2b | 通过 | — |
| C2c | 通过 | — |
| C3 | 通过 | — |
| C4 | 不通过（todo） | 已知 todo：<br>【时间参数一致性】injection.surface 把调用方 now 传到 renderTwoPart：injection.js 调 renderTwoPart 时没有传 now，展示时间仍取进程当前时间 |
| C5 | 不通过（todo） | 已知 todo：<br>【实际展示路径泄漏】selfMemory.loadExperiences：正文固定截到 400 字（packages/core/lib/self-memory.js:16-26,42-70）<br>【实际展示路径泄漏】selfMemory.recall：召回复用已截到 400 字的经历（packages/core/lib/self-memory.js:42-59）<br>【实际展示路径泄漏】selfMemory.renderBlock：每条正文截到 70 字，整块也有硬截断（packages/core/lib/self-memory.js:62-70）<br>【实际展示路径泄漏】waking.buildWakingBlock：醒来块把正文截到 60 字（packages/core/lib/waking.js:68-77）<br>【实际展示路径泄漏】recap.recap：回顾把正文压成 40 字摘要（packages/core/lib/recap.js:7-21）<br>【实际展示路径泄漏】recap.renderRecap：回顾渲染复用 40 字摘要（packages/core/lib/recap.js:47-77）<br>【实际展示路径泄漏】recallLocal：本地召回可以只返回正文首句等证据片段（packages/core/lib/local-recall.js:383-387）<br>【实际展示路径泄漏】dualRecall.recallDual：双路召回把正文切成 160 字段落（packages/core/lib/dual-recall.js:38-56）<br>【实际展示路径泄漏】activeMemory message 长正文实际输出字段：自动递消息直接输出双路召回的 160 字正文片段（packages/core/lib/active-memory.js:31-45）<br>【实际展示路径泄漏】recallLocal 无首中尾标记的正文片段：本地召回可返回不含首中尾标记的 then.text 短引文或片段，必须直接和完整正文比较<br>【实际展示路径泄漏】renderHitsForContext 差一个字预算时完整或省略：预算不足时当前实现会选择更短节选，而不是整条或省略（packages/core/lib/context-budget.js:13-32）<br>【实际展示路径泄漏】selfPrompt.render 长页面不能只保留截断正文：她的页面超过拼接上限会截断 overlay；虽有 truncated 标记，但不是完整或省略（packages/core/lib/self-prompt.js:102-113）<br>【新提的底线】recallDetail 的证据窗口应看得出是节选：recallDetail 输出 evidence 局部原文，但没有节选标记或窗口元数据（packages/core/lib/detail-recall.js:53-57,125-132） |
| C6 | 通过 | — |
| C7 | 不通过（todo） | 已知 todo：<br>【新提的底线】factStore.saveFacts 写入与取代：事实卡整份原子重写，旧字节不是新文件前缀（packages/core/lib/fact-store.js:109-123,314-326） |
| C8 | 不通过（todo） | 已知 todo：<br>【实际展示路径泄漏】waking.buildWakingBlock 显式 allowGroup 仍按记录来源隔离：allowGroup 开启后读取所有未封存经历，没有逐条判断来源会话（packages/core/lib/waking.js:18-20,54-77）<br>【新提的底线】addExperience 公开写入应保留 chatKey 来源：公开经历写入函数没有保存 chatKey，无法证明写入到读取的完整隔离链路（packages/core/lib/self-experience.js:1032-1066） |
| C9 | 不通过（todo） | 已知 todo：<br>【新提的底线】factJudge 系统生成事实的出处字段：系统生成事实没有作者、原话/推断、认领状态字段（packages/core/lib/fact-judge.js:82-89） |

## 指路摘要，不算违规

被引用、被联想的经历在注入或预算渲染里只带一句指路摘要时，不按完整展示截断记违规。摘要必须是原文开头切片，截断时以「…」结尾，省略号之前的正文不超过 24 字。完整正文也允许；其他片段形态仍算违规。当前实现若因 24 字再加省略号而达到 25 字，会在 C5 单列 todo。

## 测试自身的已知缺口

- 第 5 条：C1b 的 injection.surface 和预算渲染没有用「早先复核潮位」查询；这两个入口的较早后记通过结论未证明。
- 第 6 条：C2 的间接命中与恢复判定仍可能只认 id 或其他字段；C2a、C2b、C2c 仍有假通过空间。
- 第 7 条：C3 对安全空结果的要求及其他记录泄漏检查不完整；C3 可能假不通过、假通过，纯函数归因也可能落在上游。
- 第 8 条：factKey.readAll 分类未统一，四个支持 until 的事件入口未登记；C2a、C2c 覆盖不完整。
- 第 9 条：C6 前置要求与修复后的 C2 过滤可能冲突，1100 条正文没有独立真值；C6 的保存完整性结论仍有缺口。
- 第 10 条：C8 双路召回未检查模型和嵌入输入，activeMemory 群聊分支替身不完整，抽屉未查正文；C8 过滤生效未完全证明。
- 第 11 条：C4 未逐事件核对 audit.recall、readRecord 和 confirm 的追加次数与内容；审计副作用和幂等结论不完整。
- 第 12 条：C7 事实卡第二步会被第一步失败遮住，部分写操作结果与事件目标断言过宽；C7 覆盖不完整。
- 第 13 条：addExperienceChecked 的封存与坏行负例没有独立旧正文标记和健康正对照；similar 不泄漏结论未完全证明。
- 第 15 条：未固定测试时区，冻结 Date.now 也可能影响锁等待超时；非当前时区稳定性和锁异常归因拿不准。
- 第 16 条：第二条后记的想法与感受仍共用标记，唯一性检查有漏洞；部分 C1、C2 命中可能归因不准。
- 第 17 条：C1 部分入口没有模型可见文字，modelText 还扫描模型名等非消息字段；部分通过项不适用，环境变量可能误伤。

## 本次测试汇总

测试 694 项；通过 660 项；普通失败 0 项；todo 34 项。
逐项解析 694 项，与 TAP 汇总一致；耗时 10878.7542 ms。

每个 todo 都有同名「前置」普通测试。工具逐条读取真实 TAP error；失败消息不带「【契约】」时判定测试本身没走到，非零退出且不写报告。

命令：`node --test --test-reporter=tap --test-concurrency=2 tests/contract-consistency.test.mjs`。
