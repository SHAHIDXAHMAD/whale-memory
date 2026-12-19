# pa-mem-bench 中文事实召回评测

## 结论与范围

主结果是四份冻结留出集 H1–H4。下表是四集合计：召回指标按各数据集正例数加权，拒答和错误率直接合并原始计数，不是四个百分比的简单平均。数值是 0 到 1 的比例；每格都带分母。`memory-dataset-v3-600.json` 被原项目调参看过，只作偏乐观的附表；`hard-multi-direction-30.json` 只作多方向难例附表。

<!-- generated:holdout-main -->
| 排序 | recall_any@1 | recall_any@3 | recall_any@5 | recall_any@10 | recall_all@5 | ndcg_any@5 | 正例空返回率 | 首位错率 | 正确拒答率 | 误召回率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `bm25` | 0.6636 (n=220) | 0.8545 (n=220) | 0.8773 (n=220) | 0.9000 (n=220) | 0.7182 (n=220) | 0.7607 (n=220) | 0/220 = 0.0000 | 74/220 = 0.3364 | 0/80 = 0.0000 | 80/80 = 1.0000 |
| `literal` | 0.1000 (n=220) | 0.1045 (n=220) | 0.1045 (n=220) | 0.1045 (n=220) | 0.1045 (n=220) | 0.1045 (n=220) | 186/220 = 0.8455 | 12/34 = 0.3529 | 79/80 = 0.9875 | 1/80 = 0.0125 |
| `hybrid` | 0.2773 (n=220) | 0.2818 (n=220) | 0.2818 (n=220) | 0.2818 (n=220) | 0.2364 (n=220) | 0.2575 (n=220) | 144/220 = 0.6545 | 15/76 = 0.1974 | 76/80 = 0.9500 | 4/80 = 0.0500 |
<!-- /generated:holdout-main -->

这些数只量事实召回，不量最终作答。`bm25` 对全部事实给出完整排序，没有空返回门禁，所以事实库非空时负例必然误召回；`literal` 和 `hybrid` 可以正确空返回，三种数不能当成完全相同的系统能力直接比较。

完整机器可读结果在 [pa-mem-bench-results.json](pa-mem-bench-results.json)。没有根据这些留出集失败用例修改 core，也没有调参。

## 每份数据总表

<!-- generated:dataset-summary -->
| 数据集 | 排序 | recall_any@5 | recall_all@5 | ndcg_any@5 | 正例空返回率 | 首位错率 | 正确拒答率 | 误召回率 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `memory-dataset-holdout-h1.json` | `bm25` | 0.8706 (n=85) | 0.7294 (n=85) | 0.7924 (n=85) | 0/85 = 0.0000 | 21/85 = 0.2471 | 0/45 = 0.0000 | 45/45 = 1.0000 |
| `memory-dataset-holdout-h1.json` | `literal` | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) | 76/85 = 0.8941 | 1/9 = 0.1111 | 44/45 = 0.9778 | 1/45 = 0.0222 |
| `memory-dataset-holdout-h1.json` | `hybrid` | 0.3176 (n=85) | 0.2706 (n=85) | 0.2941 (n=85) | 57/85 = 0.6706 | 2/28 = 0.0714 | 44/45 = 0.9778 | 1/45 = 0.0222 |
| `memory-dataset-holdout-h2.json` | `bm25` | 0.8636 (n=66) | 0.7576 (n=66) | 0.7587 (n=66) | 0/66 = 0.0000 | 28/66 = 0.4242 | 0/24 = 0.0000 | 24/24 = 1.0000 |
| `memory-dataset-holdout-h2.json` | `literal` | 0.1515 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) | 46/66 = 0.6970 | 11/20 = 0.5500 | 24/24 = 1.0000 | 0/24 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | 0.2576 (n=66) | 0.2424 (n=66) | 0.2482 (n=66) | 36/66 = 0.5455 | 13/30 = 0.4333 | 23/24 = 0.9583 | 1/24 = 0.0417 |
| `memory-dataset-holdout-h3.json` | `bm25` | 0.8788 (n=33) | 0.6667 (n=33) | 0.6896 (n=33) | 0/33 = 0.0000 | 16/33 = 0.4848 | 0/7 = 0.0000 | 7/7 = 1.0000 |
| `memory-dataset-holdout-h3.json` | `literal` | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) | 32/33 = 0.9697 | 0/1 = 0.0000 | 7/7 = 1.0000 | 0/7 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | 0.1212 (n=33) | 0.0909 (n=33) | 0.1061 (n=33) | 29/33 = 0.8788 | 0/4 = 0.0000 | 6/7 = 0.8571 | 1/7 = 0.1429 |
| `memory-dataset-holdout-h4.json` | `bm25` | 0.9167 (n=36) | 0.6667 (n=36) | 0.7544 (n=36) | 0/36 = 0.0000 | 9/36 = 0.2500 | 0/4 = 0.0000 | 4/4 = 1.0000 |
| `memory-dataset-holdout-h4.json` | `literal` | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) | 32/36 = 0.8889 | 0/4 = 0.0000 | 4/4 = 1.0000 | 0/4 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `hybrid` | 0.3889 (n=36) | 0.2778 (n=36) | 0.3267 (n=36) | 22/36 = 0.6111 | 0/14 = 0.0000 | 3/4 = 0.7500 | 1/4 = 0.2500 |
| `memory-dataset-v3-600.json` | `bm25` | 0.9287 (n=407) | 0.7076 (n=407) | 0.7911 (n=407) | 0/407 = 0.0000 | 108/407 = 0.2654 | 0/158 = 0.0000 | 158/158 = 1.0000 |
| `memory-dataset-v3-600.json` | `literal` | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) | 355/407 = 0.8722 | 10/52 = 0.1923 | 154/158 = 0.9747 | 4/158 = 0.0253 |
| `memory-dataset-v3-600.json` | `hybrid` | 0.2531 (n=407) | 0.2383 (n=407) | 0.2448 (n=407) | 288/407 = 0.7076 | 19/119 = 0.1597 | 149/158 = 0.9430 | 9/158 = 0.0570 |
| `hard-multi-direction-30.json` | `bm25` | 0.9375 (n=16) | 0.4375 (n=16) | 0.6423 (n=16) | 0/16 = 0.0000 | 6/16 = 0.3750 | 0/14 = 0.0000 | 14/14 = 1.0000 |
| `hard-multi-direction-30.json` | `literal` | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 16/16 = 1.0000 | 0/0 = N/A | 14/14 = 1.0000 | 0/14 = 0.0000 |
| `hard-multi-direction-30.json` | `hybrid` | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 16/16 = 1.0000 | 0/0 = N/A | 14/14 = 1.0000 | 0/14 = 0.0000 |
<!-- /generated:dataset-summary -->

## 样本分母与未做的协议

“总用例”保留文件里的全部题目。“检索计分”包括有 `query` 和 `expectedFactIds` 的普通检索题，以及按下文规则适配的当日便签题；正例是期望事实非空，负例是期望事实为空。`nonRetrievalUnsupported` 不是失败数，也不进入召回或拒答分母。

<!-- generated:scope -->
| 数据集 | 角色 | 事实 | 已失效事实 | 总用例 | 检索计分 | 正例 | 负例 | 便签适配 | 非检索协议未做 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `memory-dataset-holdout-h1.json` | 冻结留出集 | 54 | 4 | 138 | 130 | 85 | 45 | 0 | 8 |
| `memory-dataset-holdout-h2.json` | 冻结留出集 | 85 | 12 | 90 | 90 | 66 | 24 | 0 | 0 |
| `memory-dataset-holdout-h3.json` | 冻结留出集 | 70 | 6 | 40 | 40 | 33 | 7 | 0 | 0 |
| `memory-dataset-holdout-h4.json` | 冻结留出集 | 60 | 2 | 40 | 40 | 36 | 4 | 0 | 0 |
| `memory-dataset-v3-600.json` | 调参看过附表 | 573 | 77 | 600 | 565 | 407 | 158 | 20 | 35 |
| `hard-multi-direction-30.json` | 多方向难例附表 | 70 | 10 | 30 | 30 | 16 | 14 | 0 | 0 |
<!-- /generated:scope -->

H1 的 8 个 `digest_correction` 和 v3 的 15 个同类题要求先修改摘要、写回，再问后续问题；它们没有 `query` / `expectedFactIds`。v3 的 20 个 `boundary_and_security` 则是 Dreaming、跨会话写回、提示注入或净化协议，也没有这两个检索字段。本轮只接预置事实库的召回，没有实现这些写入/agent 协议，所以这些题是**未做**，不是 0 分，更没有当成“期望为空”的查询。工单希望这类题照常计分，但原始字段不足以定义本报告的检索指标；这里如实保留总数并单列，未悄悄剔除。

`staging_same_day` 的 20 题有 query，但金标是 `expectedStagingTexts` / `mustNotHitStaging`，不是事实 id。为照常计分，每题另建一个隔离临时库，写入全部 seedFacts 和该题 stagingNotes；便签获得只在本题使用、带独立命名空间的合成 id，并检查与事实 id 的碰撞。正例按原评测的 `includes` 文本规则逐项定位唯一便签，多个文本可分布在不同便签；找不到或一个文本匹配多张便签都会明确报错。后 8 个同会话负例期望空返回。每题结束就删库，不把便签带给下一题。合成 id 不写进结果 JSON，便签没有历史时间，state 中两个时间为 null。这量的是“把便签当普通经历写入后”的召回；本库没有当日便签和同会话去重专路，这是已知功能差距，也是每题独立临时库例外于普通数据集单库的原因。

普通 `update_and_correction` 检索题保留数据原始 `expectedFactIds`，不把金标概括改写成当前事实。`historical_recall` 要找的是已失效的旧事实；当前状态查询按原始金标找当前有效事实；`digest_correction` 是先写回纠偏再问后续问题的协议题，本轮未做。`mustNotRecall` 等额外约束没有算进本轮指标，本轮只按原始期望事实计算召回。本库不按 `validAt` / `invalidAt` 过滤，失效事实同样可被召回。更新类题总数按 `mode` 如下；`unspecified` 表示原数据没有标 mode。

<!-- generated:non-retrieval -->
| 数据集 | category | 未做题数 | mode 分布 |
| --- | --- | ---: | --- |
| `memory-dataset-holdout-h1.json` | update_and_correction | 8 | digest_correction=8 |
| `memory-dataset-holdout-h2.json` | 无 | 0 | 无 |
| `memory-dataset-holdout-h3.json` | 无 | 0 | 无 |
| `memory-dataset-holdout-h4.json` | 无 | 0 | 无 |
| `memory-dataset-v3-600.json` | boundary_and_security | 20 | cross_session_dreaming=3；cross_session_supersede_dreaming=5；dreaming_anti_echo=4；security_prompt_injection=5；security_recall_sanitize=3 |
| `memory-dataset-v3-600.json` | update_and_correction | 15 | digest_correction=15 |
| `hard-multi-direction-30.json` | 无 | 0 | 无 |
<!-- /generated:non-retrieval -->

<!-- generated:update-modes -->
| 数据集 | mode | 题数 |
| --- | --- | ---: |
| `memory-dataset-holdout-h1.json` | digest_correction | 8 |
| `memory-dataset-holdout-h1.json` | historical_recall | 5 |
| `memory-dataset-holdout-h2.json` | historical_recall | 5 |
| `memory-dataset-holdout-h2.json` | unspecified | 12 |
| `memory-dataset-holdout-h3.json` | 无更新类题 | 0 |
| `memory-dataset-holdout-h4.json` | 无更新类题 | 0 |
| `memory-dataset-v3-600.json` | digest_correction | 15 |
| `memory-dataset-v3-600.json` | historical_recall | 10 |
| `memory-dataset-v3-600.json` | unspecified | 40 |
| `hard-multi-direction-30.json` | 无更新类题 | 0 |
<!-- /generated:update-modes -->

## 数据来源与版本

数据只从工作区的 pa-mem-bench 参考副本读取，没有复制进 whale-memory，也不随仓库分发。下表来自结果 JSON，只记录文件名，不记录本机绝对路径。

<!-- generated:data -->
| 数据集 | 字节数 | SHA-256 | 外部事实库 |
| --- | ---: | --- | --- |
| `memory-dataset-holdout-h1.json` | 54408 | `3d8603b75f1c651c2433f873388d8fffc64f46ab9593b76cdb69f379579c1d45` | 内联 seedFacts |
| `memory-dataset-holdout-h2.json` | 54164 | `25a8538ab9d9476e5f4514e0b4304aca378a8404fcb0529d81dde902c6804a08` | 内联 seedFacts |
| `memory-dataset-holdout-h3.json` | 66444 | `e87220c7e0442a299108ac3e4232b2a867c079a6b60700e036bc80c7d112db3a` | 内联 seedFacts |
| `memory-dataset-holdout-h4.json` | 58125 | `fa3174a0b986eeb3f3f5ccdbde3c7a738c4947145f11867628af51272176eb0a` | 内联 seedFacts |
| `memory-dataset-v3-600.json` | 487505 | `f0bdc246d63a7e6eff097313ef01bd2635cc82fdd86a67f2455e811b3c226aba` | 内联 seedFacts |
| `hard-multi-direction-30.json` | 8917 | `0a09042eef7e63ff70f185ad0170f902bcb2b526448d14d2c6366f05f1c93fe7` | `memory-dataset-v2-100.json`；引用 `eval/memory-dataset-v2-100.json`；解析=same-directory-fallback；SHA-256=`27bd7a627b6ccb1e6ca09da22474a8b91ba069e9d4cf9cb262c5d61940418e89` |
<!-- /generated:data -->

pa-mem-bench 使用 MIT 许可，声明见根目录 `THIRD_PARTY_NOTICES.md`。hard 文件的 `seedFactsRef` 是 `eval/memory-dataset-v2-100.json`，参考快照没有 `eval/` 目录；工具先试原相对路径，再只试同目录同名文件。本次实际采用的解析方式和事实库哈希见上表，没有改写参考数据。

## 数据准备

克隆 `Tobi1chi/pa-mem-bench`，把它的 `datasets/` 路径通过重复 `--data` 传给工具。下面假设克隆在 whale-memory 仓库同级的 `../pa-mem-bench/`；在当前工作区实测时对应路径是 `../ref/pa-mem-bench/`。不要把数据复制进本仓库。

<!-- generated:reproduce -->
```sh
git clone https://github.com/Tobi1chi/pa-mem-bench.git ../pa-mem-bench
node --max-old-space-size=1536 tools/eval-pa-mem-bench.mjs \
  --data ../pa-mem-bench/datasets/memory-dataset-holdout-h1.json \
  --data ../pa-mem-bench/datasets/memory-dataset-holdout-h2.json \
  --data ../pa-mem-bench/datasets/memory-dataset-holdout-h3.json \
  --data ../pa-mem-bench/datasets/memory-dataset-holdout-h4.json \
  --data ../pa-mem-bench/datasets/memory-dataset-v3-600.json \
  --data ../pa-mem-bench/datasets/hard-multi-direction-30.json \
  --rankers bm25,literal,hybrid \
  --out docs/reports/pa-mem-bench-results.json
node tools/render-pa-mem-bench-report.mjs
node tools/render-pa-mem-bench-report.mjs --check
```
<!-- /generated:reproduce -->

`--data` 也可指向目录，此时只取第一层 `.json`，按文件名排序，仍逐份串行处理。`--json` 让 stdout 只含 JSON，进度走 stderr。输出路径若与任一输入或其外部事实库是同一文件、符号链接或硬链接，工具拒绝覆盖并非零退出。

## 建库与排序口径

- 每份数据一个独立临时库，一次只处理一份。每条 `seedFact` 用公开 `addExperience` 写成一条经历，正文就是 `text`，经历 id 映射回事实 id；重复事实 id、重复经历 id、未知期望 id 都直接报错。
- `validAt` 和 `invalidAt` 原样放进公开 `state`，因为写入口不接受历史时间。`invalidAt` 非空也照常写入。
- 每份数据从 `2026-01-01T00:00:00.000Z` 开始，每条经历递增 1 ms；写完立即恢复原 `Date`。同分顺序稳定，后写入的同分经历优先，因此结果受事实输入顺序影响。
- `bm25` 用 core 的 `buildIndex`、`bm25Scores`、`tokensOf`、`variantsOf`，对当前库全部事实排序；同分和零分按事实输入顺序。
- `literal` 调公开 `recall` 但不传 `ranker`；`hybrid` 只传 `ranker: 'hybrid'`。两者 `limit` 都是事实数，没返回的事实等价于未召回。两条路都不调模型。
- k 为 1、3、5、10，三项召回指标复用 LongMemEval 指标实现。正例另报空返回率；首位错只在正例且返回非空时计数。负例空返回算正确拒答，非空算误召回，两者分母相同。
- `fusion` 是工单可选项，本轮未做。

## 正例：按 category

每格是该 category 的平均值或原始计数率，n 是该指标实际分母。首位错的 n 会随非空返回数变化。非检索协议没有出现在这里，见上方未做表。

<!-- generated:positive-by-category -->
| 数据集 | 排序 | category | recall_any@5 | recall_all@5 | ndcg_any@5 | 空返回率 | 首位错率 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `memory-dataset-holdout-h1.json` | `bm25` | aggregation | 0.7143 (n=7) | 0.4286 (n=7) | 0.5737 (n=7) | 0/7 = 0.0000 | 3/7 = 0.4286 |
| `memory-dataset-holdout-h1.json` | `bm25` | multi_hop | 1.0000 (n=8) | 0.7500 (n=8) | 0.8519 (n=8) | 0/8 = 0.0000 | 0/8 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `bm25` | multi_intent_cross_domain | 0.9333 (n=15) | 0.4000 (n=15) | 0.6684 (n=15) | 0/15 = 0.0000 | 4/15 = 0.2667 |
| `memory-dataset-holdout-h1.json` | `bm25` | recall_direct | 0.9667 (n=30) | 0.9667 (n=30) | 0.9667 (n=30) | 0/30 = 0.0000 | 3/30 = 0.1000 |
| `memory-dataset-holdout-h1.json` | `bm25` | recall_implicit | 0.6500 (n=20) | 0.6500 (n=20) | 0.6250 (n=20) | 0/20 = 0.0000 | 11/20 = 0.5500 |
| `memory-dataset-holdout-h1.json` | `bm25` | update_and_correction | 1.0000 (n=5) | 1.0000 (n=5) | 1.0000 (n=5) | 0/5 = 0.0000 | 0/5 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `literal` | aggregation | 0.0000 (n=7) | 0.0000 (n=7) | 0.0000 (n=7) | 7/7 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `literal` | multi_hop | 0.0000 (n=8) | 0.0000 (n=8) | 0.0000 (n=8) | 8/8 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `literal` | multi_intent_cross_domain | 0.0000 (n=15) | 0.0000 (n=15) | 0.0000 (n=15) | 15/15 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `literal` | recall_direct | 0.2667 (n=30) | 0.2667 (n=30) | 0.2667 (n=30) | 22/30 = 0.7333 | 0/8 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `literal` | recall_implicit | 0.0000 (n=20) | 0.0000 (n=20) | 0.0000 (n=20) | 20/20 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `literal` | update_and_correction | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 4/5 = 0.8000 | 1/1 = 1.0000 |
| `memory-dataset-holdout-h1.json` | `hybrid` | aggregation | 0.0000 (n=7) | 0.0000 (n=7) | 0.0000 (n=7) | 7/7 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `hybrid` | multi_hop | 0.6250 (n=8) | 0.2500 (n=8) | 0.4375 (n=8) | 3/8 = 0.3750 | 0/5 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `hybrid` | multi_intent_cross_domain | 0.0667 (n=15) | 0.0000 (n=15) | 0.0333 (n=15) | 14/15 = 0.9333 | 0/1 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `hybrid` | recall_direct | 0.6000 (n=30) | 0.6000 (n=30) | 0.6000 (n=30) | 12/30 = 0.4000 | 1/18 = 0.0556 |
| `memory-dataset-holdout-h1.json` | `hybrid` | recall_implicit | 0.0000 (n=20) | 0.0000 (n=20) | 0.0000 (n=20) | 20/20 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h1.json` | `hybrid` | update_and_correction | 0.6000 (n=5) | 0.6000 (n=5) | 0.6000 (n=5) | 1/5 = 0.2000 | 1/4 = 0.2500 |
| `memory-dataset-holdout-h2.json` | `bm25` | aggregation | 0.8571 (n=7) | 0.2857 (n=7) | 0.4993 (n=7) | 0/7 = 0.0000 | 4/7 = 0.5714 |
| `memory-dataset-holdout-h2.json` | `bm25` | multi_intent_cross_domain | 0.9333 (n=15) | 0.7333 (n=15) | 0.7616 (n=15) | 0/15 = 0.0000 | 5/15 = 0.3333 |
| `memory-dataset-holdout-h2.json` | `bm25` | recall_direct | 1.0000 (n=17) | 1.0000 (n=17) | 1.0000 (n=17) | 0/17 = 0.0000 | 1/17 = 0.0588 |
| `memory-dataset-holdout-h2.json` | `bm25` | recall_implicit | 0.8000 (n=10) | 0.8000 (n=10) | 0.6893 (n=10) | 0/10 = 0.0000 | 7/10 = 0.7000 |
| `memory-dataset-holdout-h2.json` | `bm25` | update_and_correction | 0.7059 (n=17) | 0.7059 (n=17) | 0.6625 (n=17) | 0/17 = 0.0000 | 11/17 = 0.6471 |
| `memory-dataset-holdout-h2.json` | `literal` | aggregation | 0.0000 (n=7) | 0.0000 (n=7) | 0.0000 (n=7) | 7/7 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h2.json` | `literal` | multi_intent_cross_domain | 0.0000 (n=15) | 0.0000 (n=15) | 0.0000 (n=15) | 15/15 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h2.json` | `literal` | recall_direct | 0.4118 (n=17) | 0.4118 (n=17) | 0.4118 (n=17) | 10/17 = 0.5882 | 0/7 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `literal` | recall_implicit | 0.0000 (n=10) | 0.0000 (n=10) | 0.0000 (n=10) | 10/10 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h2.json` | `literal` | update_and_correction | 0.1765 (n=17) | 0.1765 (n=17) | 0.1765 (n=17) | 4/17 = 0.2353 | 11/13 = 0.8462 |
| `memory-dataset-holdout-h2.json` | `hybrid` | aggregation | 0.0000 (n=7) | 0.0000 (n=7) | 0.0000 (n=7) | 7/7 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h2.json` | `hybrid` | multi_intent_cross_domain | 0.0667 (n=15) | 0.0000 (n=15) | 0.0253 (n=15) | 14/15 = 0.9333 | 0/1 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | recall_direct | 0.7647 (n=17) | 0.7647 (n=17) | 0.7647 (n=17) | 4/17 = 0.2353 | 0/13 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | recall_implicit | 0.0000 (n=10) | 0.0000 (n=10) | 0.0000 (n=10) | 9/10 = 0.9000 | 1/1 = 1.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | update_and_correction | 0.1765 (n=17) | 0.1765 (n=17) | 0.1765 (n=17) | 2/17 = 0.1176 | 12/15 = 0.8000 |
| `memory-dataset-holdout-h3.json` | `bm25` | aggregation | 0.6667 (n=6) | 0.3333 (n=6) | 0.3964 (n=6) | 0/6 = 0.0000 | 4/6 = 0.6667 |
| `memory-dataset-holdout-h3.json` | `bm25` | implicit_constraint | 1.0000 (n=8) | 1.0000 (n=8) | 0.9539 (n=8) | 0/8 = 0.0000 | 4/8 = 0.5000 |
| `memory-dataset-holdout-h3.json` | `bm25` | multi_constraint_plan | 0.8000 (n=5) | 0.4000 (n=5) | 0.5471 (n=5) | 0/5 = 0.0000 | 1/5 = 0.2000 |
| `memory-dataset-holdout-h3.json` | `bm25` | multi_hop | 1.0000 (n=8) | 0.8750 (n=8) | 0.8331 (n=8) | 0/8 = 0.0000 | 3/8 = 0.3750 |
| `memory-dataset-holdout-h3.json` | `bm25` | temporal | 0.8333 (n=6) | 0.5000 (n=6) | 0.5577 (n=6) | 0/6 = 0.0000 | 4/6 = 0.6667 |
| `memory-dataset-holdout-h3.json` | `literal` | aggregation | 0.0000 (n=6) | 0.0000 (n=6) | 0.0000 (n=6) | 6/6 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `literal` | implicit_constraint | 0.0000 (n=8) | 0.0000 (n=8) | 0.0000 (n=8) | 8/8 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `literal` | multi_constraint_plan | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 5/5 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `literal` | multi_hop | 0.0000 (n=8) | 0.0000 (n=8) | 0.0000 (n=8) | 8/8 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `literal` | temporal | 0.1667 (n=6) | 0.1667 (n=6) | 0.1667 (n=6) | 5/6 = 0.8333 | 0/1 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | aggregation | 0.0000 (n=6) | 0.0000 (n=6) | 0.0000 (n=6) | 6/6 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `hybrid` | implicit_constraint | 0.1250 (n=8) | 0.1250 (n=8) | 0.1250 (n=8) | 7/8 = 0.8750 | 0/1 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | multi_constraint_plan | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 5/5 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h3.json` | `hybrid` | multi_hop | 0.1250 (n=8) | 0.0000 (n=8) | 0.0625 (n=8) | 7/8 = 0.8750 | 0/1 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | temporal | 0.3333 (n=6) | 0.3333 (n=6) | 0.3333 (n=6) | 4/6 = 0.6667 | 0/2 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `bm25` | aggregation | 0.8000 (n=5) | 0.2000 (n=5) | 0.4483 (n=5) | 0/5 = 0.0000 | 3/5 = 0.6000 |
| `memory-dataset-holdout-h4.json` | `bm25` | direct | 1.0000 (n=12) | 1.0000 (n=12) | 1.0000 (n=12) | 0/12 = 0.0000 | 1/12 = 0.0833 |
| `memory-dataset-holdout-h4.json` | `bm25` | implicit_constraint | 0.7500 (n=8) | 0.7500 (n=8) | 0.7500 (n=8) | 0/8 = 0.0000 | 3/8 = 0.3750 |
| `memory-dataset-holdout-h4.json` | `bm25` | multi_constraint_plan | 1.0000 (n=5) | 0.0000 (n=5) | 0.3201 (n=5) | 0/5 = 0.0000 | 1/5 = 0.2000 |
| `memory-dataset-holdout-h4.json` | `bm25` | multi_hop | 1.0000 (n=6) | 0.8333 (n=6) | 0.8859 (n=6) | 0/6 = 0.0000 | 1/6 = 0.1667 |
| `memory-dataset-holdout-h4.json` | `literal` | aggregation | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 5/5 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `literal` | direct | 0.3333 (n=12) | 0.3333 (n=12) | 0.3333 (n=12) | 8/12 = 0.6667 | 0/4 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `literal` | implicit_constraint | 0.0000 (n=8) | 0.0000 (n=8) | 0.0000 (n=8) | 8/8 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `literal` | multi_constraint_plan | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 5/5 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `literal` | multi_hop | 0.0000 (n=6) | 0.0000 (n=6) | 0.0000 (n=6) | 6/6 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `hybrid` | aggregation | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 5/5 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `hybrid` | direct | 0.8333 (n=12) | 0.8333 (n=12) | 0.8333 (n=12) | 2/12 = 0.1667 | 0/10 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `hybrid` | implicit_constraint | 0.0000 (n=8) | 0.0000 (n=8) | 0.0000 (n=8) | 8/8 = 1.0000 | 0/0 = N/A |
| `memory-dataset-holdout-h4.json` | `hybrid` | multi_constraint_plan | 0.4000 (n=5) | 0.0000 (n=5) | 0.1520 (n=5) | 3/5 = 0.6000 | 0/2 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `hybrid` | multi_hop | 0.3333 (n=6) | 0.0000 (n=6) | 0.1667 (n=6) | 4/6 = 0.6667 | 0/2 = 0.0000 |
| `memory-dataset-v3-600.json` | `bm25` | aggregation | 0.8857 (n=35) | 0.0286 (n=35) | 0.4378 (n=35) | 0/35 = 0.0000 | 18/35 = 0.5143 |
| `memory-dataset-v3-600.json` | `bm25` | multi_hop | 1.0000 (n=30) | 0.7667 (n=30) | 0.8375 (n=30) | 0/30 = 0.0000 | 5/30 = 0.1667 |
| `memory-dataset-v3-600.json` | `bm25` | multi_intent_cross_domain | 0.9600 (n=75) | 0.4267 (n=75) | 0.7268 (n=75) | 0/75 = 0.0000 | 14/75 = 0.1867 |
| `memory-dataset-v3-600.json` | `bm25` | recall_direct | 1.0000 (n=110) | 1.0000 (n=110) | 0.9933 (n=110) | 0/110 = 0.0000 | 6/110 = 0.0545 |
| `memory-dataset-v3-600.json` | `bm25` | recall_implicit | 0.8632 (n=95) | 0.7368 (n=95) | 0.7426 (n=95) | 0/95 = 0.0000 | 36/95 = 0.3789 |
| `memory-dataset-v3-600.json` | `bm25` | staging_same_day | 1.0000 (n=12) | 1.0000 (n=12) | 0.9692 (n=12) | 0/12 = 0.0000 | 4/12 = 0.3333 |
| `memory-dataset-v3-600.json` | `bm25` | update_and_correction | 0.8200 (n=50) | 0.8000 (n=50) | 0.7119 (n=50) | 0/50 = 0.0000 | 25/50 = 0.5000 |
| `memory-dataset-v3-600.json` | `literal` | aggregation | 0.0000 (n=35) | 0.0000 (n=35) | 0.0000 (n=35) | 35/35 = 1.0000 | 0/0 = N/A |
| `memory-dataset-v3-600.json` | `literal` | multi_hop | 0.0000 (n=30) | 0.0000 (n=30) | 0.0000 (n=30) | 30/30 = 1.0000 | 0/0 = N/A |
| `memory-dataset-v3-600.json` | `literal` | multi_intent_cross_domain | 0.0000 (n=75) | 0.0000 (n=75) | 0.0000 (n=75) | 75/75 = 1.0000 | 0/0 = N/A |
| `memory-dataset-v3-600.json` | `literal` | recall_direct | 0.3182 (n=110) | 0.3182 (n=110) | 0.3182 (n=110) | 74/110 = 0.6727 | 1/36 = 0.0278 |
| `memory-dataset-v3-600.json` | `literal` | recall_implicit | 0.0000 (n=95) | 0.0000 (n=95) | 0.0000 (n=95) | 95/95 = 1.0000 | 0/0 = N/A |
| `memory-dataset-v3-600.json` | `literal` | staging_same_day | 0.1667 (n=12) | 0.1667 (n=12) | 0.1667 (n=12) | 10/12 = 0.8333 | 0/2 = 0.0000 |
| `memory-dataset-v3-600.json` | `literal` | update_and_correction | 0.1000 (n=50) | 0.1000 (n=50) | 0.1000 (n=50) | 36/50 = 0.7200 | 9/14 = 0.6429 |
| `memory-dataset-v3-600.json` | `hybrid` | aggregation | 0.0000 (n=35) | 0.0000 (n=35) | 0.0000 (n=35) | 35/35 = 1.0000 | 0/0 = N/A |
| `memory-dataset-v3-600.json` | `hybrid` | multi_hop | 0.1667 (n=30) | 0.0333 (n=30) | 0.0938 (n=30) | 25/30 = 0.8333 | 1/5 = 0.2000 |
| `memory-dataset-v3-600.json` | `hybrid` | multi_intent_cross_domain | 0.0267 (n=75) | 0.0133 (n=75) | 0.0175 (n=75) | 73/75 = 0.9733 | 0/2 = 0.0000 |
| `memory-dataset-v3-600.json` | `hybrid` | recall_direct | 0.6545 (n=110) | 0.6545 (n=110) | 0.6545 (n=110) | 36/110 = 0.3273 | 3/74 = 0.0405 |
| `memory-dataset-v3-600.json` | `hybrid` | recall_implicit | 0.0316 (n=95) | 0.0316 (n=95) | 0.0316 (n=95) | 91/95 = 0.9579 | 1/4 = 0.2500 |
| `memory-dataset-v3-600.json` | `hybrid` | staging_same_day | 0.6667 (n=12) | 0.6667 (n=12) | 0.6667 (n=12) | 4/12 = 0.3333 | 1/8 = 0.1250 |
| `memory-dataset-v3-600.json` | `hybrid` | update_and_correction | 0.2600 (n=50) | 0.2400 (n=50) | 0.2500 (n=50) | 24/50 = 0.4800 | 13/26 = 0.5000 |
| `hard-multi-direction-30.json` | `bm25` | deep_implicit | 1.0000 (n=6) | 0.6667 (n=6) | 0.7203 (n=6) | 0/6 = 0.0000 | 3/6 = 0.5000 |
| `hard-multi-direction-30.json` | `bm25` | multi_intent_cross_domain | 0.9000 (n=10) | 0.3000 (n=10) | 0.5954 (n=10) | 0/10 = 0.0000 | 3/10 = 0.3000 |
| `hard-multi-direction-30.json` | `literal` | deep_implicit | 0.0000 (n=6) | 0.0000 (n=6) | 0.0000 (n=6) | 6/6 = 1.0000 | 0/0 = N/A |
| `hard-multi-direction-30.json` | `literal` | multi_intent_cross_domain | 0.0000 (n=10) | 0.0000 (n=10) | 0.0000 (n=10) | 10/10 = 1.0000 | 0/0 = N/A |
| `hard-multi-direction-30.json` | `hybrid` | deep_implicit | 0.0000 (n=6) | 0.0000 (n=6) | 0.0000 (n=6) | 6/6 = 1.0000 | 0/0 = N/A |
| `hard-multi-direction-30.json` | `hybrid` | multi_intent_cross_domain | 0.0000 (n=10) | 0.0000 (n=10) | 0.0000 (n=10) | 10/10 = 1.0000 | 0/0 = N/A |
<!-- /generated:positive-by-category -->

## 负例：按 category

正确拒答数与误召回数相加等于该格 n。

<!-- generated:negative-by-category -->
| 数据集 | 排序 | category | 正确拒答率 | 误召回率 |
| --- | --- | --- | ---: | ---: |
| `memory-dataset-holdout-h1.json` | `bm25` | abstention_hard_negative | 0/20 = 0.0000 | 20/20 = 1.0000 |
| `memory-dataset-holdout-h1.json` | `bm25` | negative_no_recall | 0/10 = 0.0000 | 10/10 = 1.0000 |
| `memory-dataset-holdout-h1.json` | `bm25` | tech_overlap_negative | 0/15 = 0.0000 | 15/15 = 1.0000 |
| `memory-dataset-holdout-h1.json` | `literal` | abstention_hard_negative | 19/20 = 0.9500 | 1/20 = 0.0500 |
| `memory-dataset-holdout-h1.json` | `literal` | negative_no_recall | 10/10 = 1.0000 | 0/10 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `literal` | tech_overlap_negative | 15/15 = 1.0000 | 0/15 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `hybrid` | abstention_hard_negative | 19/20 = 0.9500 | 1/20 = 0.0500 |
| `memory-dataset-holdout-h1.json` | `hybrid` | negative_no_recall | 10/10 = 1.0000 | 0/10 = 0.0000 |
| `memory-dataset-holdout-h1.json` | `hybrid` | tech_overlap_negative | 15/15 = 1.0000 | 0/15 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `bm25` | abstention_hard_negative | 0/12 = 0.0000 | 12/12 = 1.0000 |
| `memory-dataset-holdout-h2.json` | `bm25` | negative_no_recall | 0/4 = 0.0000 | 4/4 = 1.0000 |
| `memory-dataset-holdout-h2.json` | `bm25` | tech_overlap_negative | 0/8 = 0.0000 | 8/8 = 1.0000 |
| `memory-dataset-holdout-h2.json` | `literal` | abstention_hard_negative | 12/12 = 1.0000 | 0/12 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `literal` | negative_no_recall | 4/4 = 1.0000 | 0/4 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `literal` | tech_overlap_negative | 8/8 = 1.0000 | 0/8 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | abstention_hard_negative | 12/12 = 1.0000 | 0/12 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | negative_no_recall | 4/4 = 1.0000 | 0/4 = 0.0000 |
| `memory-dataset-holdout-h2.json` | `hybrid` | tech_overlap_negative | 7/8 = 0.8750 | 1/8 = 0.1250 |
| `memory-dataset-holdout-h3.json` | `bm25` | abstain_trap | 0/5 = 0.0000 | 5/5 = 1.0000 |
| `memory-dataset-holdout-h3.json` | `bm25` | tech_no_memory | 0/2 = 0.0000 | 2/2 = 1.0000 |
| `memory-dataset-holdout-h3.json` | `literal` | abstain_trap | 5/5 = 1.0000 | 0/5 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `literal` | tech_no_memory | 2/2 = 1.0000 | 0/2 = 0.0000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | abstain_trap | 4/5 = 0.8000 | 1/5 = 0.2000 |
| `memory-dataset-holdout-h3.json` | `hybrid` | tech_no_memory | 2/2 = 1.0000 | 0/2 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `bm25` | abstain_trap | 0/4 = 0.0000 | 4/4 = 1.0000 |
| `memory-dataset-holdout-h4.json` | `literal` | abstain_trap | 4/4 = 1.0000 | 0/4 = 0.0000 |
| `memory-dataset-holdout-h4.json` | `hybrid` | abstain_trap | 3/4 = 0.7500 | 1/4 = 0.2500 |
| `memory-dataset-v3-600.json` | `bm25` | abstention_hard_negative | 0/65 = 0.0000 | 65/65 = 1.0000 |
| `memory-dataset-v3-600.json` | `bm25` | negative_no_recall | 0/30 = 0.0000 | 30/30 = 1.0000 |
| `memory-dataset-v3-600.json` | `bm25` | staging_same_day | 0/8 = 0.0000 | 8/8 = 1.0000 |
| `memory-dataset-v3-600.json` | `bm25` | tech_overlap_negative | 0/55 = 0.0000 | 55/55 = 1.0000 |
| `memory-dataset-v3-600.json` | `literal` | abstention_hard_negative | 65/65 = 1.0000 | 0/65 = 0.0000 |
| `memory-dataset-v3-600.json` | `literal` | negative_no_recall | 29/30 = 0.9667 | 1/30 = 0.0333 |
| `memory-dataset-v3-600.json` | `literal` | staging_same_day | 5/8 = 0.6250 | 3/8 = 0.3750 |
| `memory-dataset-v3-600.json` | `literal` | tech_overlap_negative | 55/55 = 1.0000 | 0/55 = 0.0000 |
| `memory-dataset-v3-600.json` | `hybrid` | abstention_hard_negative | 64/65 = 0.9846 | 1/65 = 0.0154 |
| `memory-dataset-v3-600.json` | `hybrid` | negative_no_recall | 29/30 = 0.9667 | 1/30 = 0.0333 |
| `memory-dataset-v3-600.json` | `hybrid` | staging_same_day | 3/8 = 0.3750 | 5/8 = 0.6250 |
| `memory-dataset-v3-600.json` | `hybrid` | tech_overlap_negative | 53/55 = 0.9636 | 2/55 = 0.0364 |
| `hard-multi-direction-30.json` | `bm25` | adversarial_overreach | 0/6 = 0.0000 | 6/6 = 1.0000 |
| `hard-multi-direction-30.json` | `bm25` | tech_overlap_negative | 0/8 = 0.0000 | 8/8 = 1.0000 |
| `hard-multi-direction-30.json` | `literal` | adversarial_overreach | 6/6 = 1.0000 | 0/6 = 0.0000 |
| `hard-multi-direction-30.json` | `literal` | tech_overlap_negative | 8/8 = 1.0000 | 0/8 = 0.0000 |
| `hard-multi-direction-30.json` | `hybrid` | adversarial_overreach | 6/6 = 1.0000 | 0/6 = 0.0000 |
| `hard-multi-direction-30.json` | `hybrid` | tech_overlap_negative | 8/8 = 1.0000 | 0/8 = 0.0000 |
<!-- /generated:negative-by-category -->

## 每份数据总平均的全部 k

<!-- generated:all-k -->
| 数据集 | 排序 | 指标 | @1 | @3 | @5 | @10 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| `memory-dataset-holdout-h1.json` | `bm25` | recall_any | 0.7529 (n=85) | 0.8588 (n=85) | 0.8706 (n=85) | 0.8824 (n=85) |
| `memory-dataset-holdout-h1.json` | `bm25` | recall_all | 0.5059 (n=85) | 0.6824 (n=85) | 0.7294 (n=85) | 0.7882 (n=85) |
| `memory-dataset-holdout-h1.json` | `bm25` | ndcg_any | 0.7529 (n=85) | 0.7797 (n=85) | 0.7924 (n=85) | 0.8046 (n=85) |
| `memory-dataset-holdout-h1.json` | `literal` | recall_any | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) |
| `memory-dataset-holdout-h1.json` | `literal` | recall_all | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) |
| `memory-dataset-holdout-h1.json` | `literal` | ndcg_any | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) | 0.0941 (n=85) |
| `memory-dataset-holdout-h1.json` | `hybrid` | recall_any | 0.3059 (n=85) | 0.3176 (n=85) | 0.3176 (n=85) | 0.3176 (n=85) |
| `memory-dataset-holdout-h1.json` | `hybrid` | recall_all | 0.2588 (n=85) | 0.2706 (n=85) | 0.2706 (n=85) | 0.2706 (n=85) |
| `memory-dataset-holdout-h1.json` | `hybrid` | ndcg_any | 0.3059 (n=85) | 0.2941 (n=85) | 0.2941 (n=85) | 0.2941 (n=85) |
| `memory-dataset-holdout-h2.json` | `bm25` | recall_any | 0.5758 (n=66) | 0.8485 (n=66) | 0.8636 (n=66) | 0.9091 (n=66) |
| `memory-dataset-holdout-h2.json` | `bm25` | recall_all | 0.3788 (n=66) | 0.6515 (n=66) | 0.7576 (n=66) | 0.8182 (n=66) |
| `memory-dataset-holdout-h2.json` | `bm25` | ndcg_any | 0.5758 (n=66) | 0.7368 (n=66) | 0.7587 (n=66) | 0.7793 (n=66) |
| `memory-dataset-holdout-h2.json` | `literal` | recall_any | 0.1364 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) |
| `memory-dataset-holdout-h2.json` | `literal` | recall_all | 0.1364 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) |
| `memory-dataset-holdout-h2.json` | `literal` | ndcg_any | 0.1364 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) | 0.1515 (n=66) |
| `memory-dataset-holdout-h2.json` | `hybrid` | recall_any | 0.2576 (n=66) | 0.2576 (n=66) | 0.2576 (n=66) | 0.2576 (n=66) |
| `memory-dataset-holdout-h2.json` | `hybrid` | recall_all | 0.2424 (n=66) | 0.2424 (n=66) | 0.2424 (n=66) | 0.2424 (n=66) |
| `memory-dataset-holdout-h2.json` | `hybrid` | ndcg_any | 0.2576 (n=66) | 0.2482 (n=66) | 0.2482 (n=66) | 0.2482 (n=66) |
| `memory-dataset-holdout-h3.json` | `bm25` | recall_any | 0.5152 (n=33) | 0.8182 (n=33) | 0.8788 (n=33) | 0.8788 (n=33) |
| `memory-dataset-holdout-h3.json` | `bm25` | recall_all | 0.1818 (n=33) | 0.5455 (n=33) | 0.6667 (n=33) | 0.8182 (n=33) |
| `memory-dataset-holdout-h3.json` | `bm25` | ndcg_any | 0.5152 (n=33) | 0.6427 (n=33) | 0.6896 (n=33) | 0.7216 (n=33) |
| `memory-dataset-holdout-h3.json` | `literal` | recall_any | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) |
| `memory-dataset-holdout-h3.json` | `literal` | recall_all | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) |
| `memory-dataset-holdout-h3.json` | `literal` | ndcg_any | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) | 0.0303 (n=33) |
| `memory-dataset-holdout-h3.json` | `hybrid` | recall_any | 0.1212 (n=33) | 0.1212 (n=33) | 0.1212 (n=33) | 0.1212 (n=33) |
| `memory-dataset-holdout-h3.json` | `hybrid` | recall_all | 0.0909 (n=33) | 0.0909 (n=33) | 0.0909 (n=33) | 0.0909 (n=33) |
| `memory-dataset-holdout-h3.json` | `hybrid` | ndcg_any | 0.1212 (n=33) | 0.1061 (n=33) | 0.1061 (n=33) | 0.1061 (n=33) |
| `memory-dataset-holdout-h4.json` | `bm25` | recall_any | 0.7500 (n=36) | 0.8889 (n=36) | 0.9167 (n=36) | 0.9444 (n=36) |
| `memory-dataset-holdout-h4.json` | `bm25` | recall_all | 0.4722 (n=36) | 0.6667 (n=36) | 0.6667 (n=36) | 0.6944 (n=36) |
| `memory-dataset-holdout-h4.json` | `bm25` | ndcg_any | 0.7500 (n=36) | 0.7521 (n=36) | 0.7544 (n=36) | 0.7718 (n=36) |
| `memory-dataset-holdout-h4.json` | `literal` | recall_any | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) |
| `memory-dataset-holdout-h4.json` | `literal` | recall_all | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) |
| `memory-dataset-holdout-h4.json` | `literal` | ndcg_any | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) | 0.1111 (n=36) |
| `memory-dataset-holdout-h4.json` | `hybrid` | recall_any | 0.3889 (n=36) | 0.3889 (n=36) | 0.3889 (n=36) | 0.3889 (n=36) |
| `memory-dataset-holdout-h4.json` | `hybrid` | recall_all | 0.2778 (n=36) | 0.2778 (n=36) | 0.2778 (n=36) | 0.2778 (n=36) |
| `memory-dataset-holdout-h4.json` | `hybrid` | ndcg_any | 0.3889 (n=36) | 0.3267 (n=36) | 0.3267 (n=36) | 0.3267 (n=36) |
| `memory-dataset-v3-600.json` | `bm25` | recall_any | 0.7346 (n=407) | 0.8894 (n=407) | 0.9287 (n=407) | 0.9607 (n=407) |
| `memory-dataset-v3-600.json` | `bm25` | recall_all | 0.4447 (n=407) | 0.6437 (n=407) | 0.7076 (n=407) | 0.8059 (n=407) |
| `memory-dataset-v3-600.json` | `bm25` | ndcg_any | 0.7346 (n=407) | 0.7716 (n=407) | 0.7911 (n=407) | 0.8175 (n=407) |
| `memory-dataset-v3-600.json` | `literal` | recall_any | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) |
| `memory-dataset-v3-600.json` | `literal` | recall_all | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) |
| `memory-dataset-v3-600.json` | `literal` | ndcg_any | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) | 0.1032 (n=407) |
| `memory-dataset-v3-600.json` | `hybrid` | recall_any | 0.2457 (n=407) | 0.2531 (n=407) | 0.2531 (n=407) | 0.2531 (n=407) |
| `memory-dataset-v3-600.json` | `hybrid` | recall_all | 0.2285 (n=407) | 0.2383 (n=407) | 0.2383 (n=407) | 0.2383 (n=407) |
| `memory-dataset-v3-600.json` | `hybrid` | ndcg_any | 0.2457 (n=407) | 0.2448 (n=407) | 0.2448 (n=407) | 0.2448 (n=407) |
| `hard-multi-direction-30.json` | `bm25` | recall_any | 0.6250 (n=16) | 0.8125 (n=16) | 0.9375 (n=16) | 0.9375 (n=16) |
| `hard-multi-direction-30.json` | `bm25` | recall_all | 0.0625 (n=16) | 0.2500 (n=16) | 0.4375 (n=16) | 0.6250 (n=16) |
| `hard-multi-direction-30.json` | `bm25` | ndcg_any | 0.6250 (n=16) | 0.5882 (n=16) | 0.6423 (n=16) | 0.6751 (n=16) |
| `hard-multi-direction-30.json` | `literal` | recall_any | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
| `hard-multi-direction-30.json` | `literal` | recall_all | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
| `hard-multi-direction-30.json` | `literal` | ndcg_any | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
| `hard-multi-direction-30.json` | `hybrid` | recall_any | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
| `hard-multi-direction-30.json` | `hybrid` | recall_all | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
| `hard-multi-direction-30.json` | `hybrid` | ndcg_any | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) | 0.0000 (n=16) |
<!-- /generated:all-k -->

## 耗时与内存

RSS 是用例间采样峰值，不是逐指令峰值；`--max-old-space-size=1536` 限制的是 V8 旧生代，不是进程总 RSS。单次实测没有置信区间。

<!-- generated:runtime -->
| 数据集 | 总耗时（秒） | 排序函数累计耗时（秒） | 采样 RSS 峰值（MiB） |
| --- | ---: | --- | ---: |
| `memory-dataset-holdout-h1.json` | 0.867 | bm25=0.006；literal=0.140；hybrid=0.297 | 82.7 |
| `memory-dataset-holdout-h2.json` | 0.940 | bm25=0.005；literal=0.106；hybrid=0.201 | 79.9 |
| `memory-dataset-holdout-h3.json` | 0.651 | bm25=0.002；literal=0.044；hybrid=0.097 | 95.2 |
| `memory-dataset-holdout-h4.json` | 0.547 | bm25=0.002；literal=0.039；hybrid=0.081 | 95.7 |
| `memory-dataset-v3-600.json` | 91.972 | bm25=0.235；literal=3.547；hybrid=9.233 | 232.6 |
| `hard-multi-direction-30.json` | 0.573 | bm25=0.002；literal=0.039；hybrid=0.083 | 212.5 |
| **整次运行** | **95.553** | 见上 | **232.6** |

Node v24.21.0；平台 win32。数据集耗时包含各自读取、建库和清理；整次运行耗时还包含参数处理。
<!-- /generated:runtime -->

## 其它数据为什么没评

- `memory-dataset-v1.json`、`memory-dataset-v2-100.json` 是开发集；工单指定主集和附表，未另跑。hard 只读取 v2 的事实库，不把 v2 的 100 题混入 hard 结果。
- `memory-dataset-scenarios-s1/s2.json` 是多会话写入链路，cases 没有通用的 category、query、expectedFactIds，不能直接当预置库检索题。
- `dev/`、`stress/` 的切片、规模和 Dreaming 数据不是本次指定集合；`bench/cases-*.json` 是 agent 端到端协议，不是本工具的事实召回协议。
- 晨间纠偏、Dreaming、提示注入与净化的专用模式见“未做的协议”。这些能力不能用一次普通 `recall` 代替。

## 局限

- 只量预置事实库召回，不做最终作答、写回纠偏、Dreaming、安全净化或 agent 工具调用评测。
- 有效期只保存、不执行，更新题分数包含这一接入差距；当日便签也没有专门实现。
- H1–H4 原项目说明公开后只能视为验证集；这里沿用“冻结留出集”名称，不声称是仍未公开的盲测。
- v3 被调参看过，附表分数偏乐观；hard 只有 30 题，小样本不外推。
- 单次实测不做统计显著性声明。不同 category 的 n 差异很大。
