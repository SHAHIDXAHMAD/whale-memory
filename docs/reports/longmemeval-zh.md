# LongMemEval 会话级召回评测

## 结论与范围

<!-- generated:overview -->
- S 集（全部题目，实际选中 500 题）使用 `bm25`、`fusion`、`literal`、`hybrid`。
- oracle（全部题目，实际选中 500 题）使用 `bm25`、`fusion`、`literal`、`hybrid`。
<!-- /generated:overview -->

下表是 S 集的会话召回指标。数值是 0 到 1 的比例，括号内是该格的题目数。评测不调用模型。

<!-- generated:main -->
| 排序 | recall_all@5 | ndcg_any@5 | recall_all@10 | ndcg_any@10 |
| --- | ---: | ---: | ---: | ---: |
| `bm25` | 0.8401 (n=419) | 0.8705 (n=419) | 0.9021 (n=419) | 0.8832 (n=419) |
| `fusion` | 0.8401 (n=419) | 0.8663 (n=419) | 0.9021 (n=419) | 0.8799 (n=419) |
| `literal` | 0.2196 (n=419) | 0.2851 (n=419) | 0.2196 (n=419) | 0.2850 (n=419) |
| `hybrid` | 0.2864 (n=419) | 0.4077 (n=419) | 0.2864 (n=419) | 0.4076 (n=419) |
<!-- /generated:main -->

这些数只说明会话召回，不说明最终作答对不对。`literal` 和 `hybrid` 的防编造门禁会主动返回空，因此它们的召回数不能与不带门禁的 `bm25`、`fusion` 当成同一种系统能力直接比较。

完整机器可读结果在 [longmemeval-s-results.json](longmemeval-s-results.json) 和 [longmemeval-oracle-results.json](longmemeval-oracle-results.json)。

## 样本分母

拒答题和非拒答但无正确文档的题都不进入召回指标，两类排除互斥；表中另列全部无正确文档的题数，其中包括一部分拒答题。

<!-- generated:scope -->
| 项目 | S 集 | oracle |
| --- | ---: | ---: |
| 选中题数 | 500 | 500 |
| 排除拒答 | 30 | 30 |
| 排除非拒答且无正确文档 | 51 | 51 |
| 含拒答在内无正确文档 | 72 | 72 |
| 召回指标分母 | 419 | 419 |
<!-- /generated:scope -->

## 数据来源与版本

正式全集从工作目录的 `data/` 读取，不随仓库分发。JSONL 逐行流式读取，没有整读大 JSON。下表的文件名、字节数和哈希来自两份结果 JSON。

<!-- generated:data -->
| 文件 | 说明 | 字节数 | SHA-256 |
| --- | --- | ---: | --- |
| `s.jsonl` | 主评测集，S 版 2025-09 cleaned | 256574761 | `7ccdc85797d46b6d75337fa6d4987d3ed0be6e5b69b7b797dfec0f46f58379a5` |
| `oracle.jsonl` | oracle 通路检查 | 14155132 | `8b915030af3f37b24f95d1fae227d906b3b413774e60f929df4ee503c67c3b9d` |
<!-- /generated:data -->

参考实现是工作区 `ref/longmemeval/` 中的官方 `run_retrieval.py`、`eval_utils.py`、`print_retrieval_metrics.py`。指标公式来自 MIT 许可的 LongMemEval，声明见根目录 `THIRD_PARTY_NOTICES.md`。

## 数据准备

以下准备命令仅适用于正式全集。使用自备 JSONL 时，请按复现命令中的文件名放置数据。

从 Hugging Face 的 `xiaowu0162/longmemeval-cleaned` 下载官方 cleaned 数据，数据集许可证为 MIT。官方文件是顶层大 JSON 数组；先用 `tools/longmemeval-to-jsonl.mjs` 流式转换成一行一题的 JSONL。工具会转义 U+2028、U+2029，避免 Node 按行读取时把一题切断。以下命令都在仓库根目录执行，输入和输出放在仓库同级的 `data/` 目录。

```sh
node tools/longmemeval-to-jsonl.mjs ../data/longmemeval_s_cleaned.json ../data/s.jsonl
node tools/longmemeval-to-jsonl.mjs ../data/longmemeval_oracle.json ../data/oracle.jsonl
```

Windows 可直接复制下面两条单行命令，内容与上面相同：

```text
node tools/longmemeval-to-jsonl.mjs ../data/longmemeval_s_cleaned.json ../data/s.jsonl
node tools/longmemeval-to-jsonl.mjs ../data/longmemeval_oracle.json ../data/oracle.jsonl
```

## 口径

- 每题单独建语料，每个 haystack 会话是一篇文档，文档 id 就是会话 id。
- 文档正文只用所有 `role === 'user'` 的轮次，按原顺序用一个空格连接；assistant 轮不进文档。
- id 含 `answer` 的文档是正确文档。若该会话没有任何 user 轮 `has_answer === true`，按官方 Python `str.replace` 的行为把 id 中全部 `answer` 改成 `noans`，不再算正确文档。`answer_session_ids` 不另作标签来源。
- k 为 1、3、5、10、30、50。`recall_any@k` 要求至少一篇正确文档进入前 k；`recall_all@k` 要求全部进入；`ndcg_any@k` 使用二值相关度。
- `firstWrong` 只统计返回非空的非拒答题，第一条不是正确会话就计错；没有正确会话但返回内容也计错。分母随非空返回数变化，并按题型分层写入 JSON。
- `--split dev|holdout|all` 按 `sha256(question_id)` 首位分组，`0–7` 为 dev，`8–f` 为 holdout。
- DCG 第 1 位不折扣，第 i 位除以 `log2(i)`。理想 DCG 由全语料相关度降序得到；理想 DCG 为 0 时 NDCG 为 0。实现逐项对应官方 `evaluate_retrieval`。

## 排序方法

以下介绍工具支持的排序。S 集和 oracle 各自使用的排序见开头。

### `bm25`

直接调用 core 导出的 `buildIndex`、`bm25Scores`、`tokensOf`、`variantsOf`。查询变体拼接后分词，对当前题全部会话打分，按分数降序；同分和零分都保持语料原顺序。只有排序，没有放行门禁。

### `fusion`

BM25 通道与 `context-vectors.js` 的 `corpusEmbedder` 通道分别排序，正分候选按 `1 / (61 + 从 0 开始的名次)` 做 RRF，融合分同分时按语料原顺序；未进入任一正分榜单的文档按原序补在末尾，所以仍得到完整排序。

**这里的向量是当前语料内学习到的 PPMI 分布向量，不是语义模型向量。** 没有加载 Ollama，也没有请求外部接口。为覆盖 k=50 和完整排序，本工具不采用 `dual-recall.js` 面向少量候选的每通道前 20 截断，RRF 公式和归一化点积做法一致。最终融合分同分时，core 沿用 Map 插入顺序，本工具有意按语料下标保持稳定完整排序；`tests/eval-longmemeval.test.mjs` 的 `apple pear / bird apple bird` 反例钉住这一差别。

### `literal` 与 `hybrid`

每题在 `os.tmpdir()` 下新建独立临时目录，用公开 `addExperience` 写入，再在 `finally` 中删除。正文只用 user 轮，不写 assistant 轮。公开接口正文上限是 2000 个 UTF-16 code unit；同一会话按 user 轮边界优先分成多条经历，单轮仍过长时在空白处优先分段。每段都保留原文顺序，不删正文，纯空白段不写入。

`addExperience` 不接受顶层历史 `at`/`day`，所以 `haystack_dates` 原样写入公开字段 `state.at`；没有伪造核心行的历史日期。另设 `source: 'longmemeval'`。评测进程只在同步写临时库时替换时钟：每题从 `2026-01-01T00:00:00.000Z` 开始，每条经历递增 1 ms，随后立即恢复。这样经历 ID 的时间前缀不同，同分排序确定。对用写入时间决胜的同分候选，后写入的经历优先；递增时钟消除了真实写入时可能出现的毫秒级并列，因此同分结果受 haystack 输入顺序影响。建立 ID 到会话的映射前还检查重复，发现重复立即报错。`haystack_dates` 不参与排序。

召回时，`literal` 完全不传 `ranker`；`hybrid` 只传 `ranker: 'hybrid'`。两者 `limit` 都设成该题写入的经历数，以便覆盖 k=50。返回经历按原顺序映射回会话 id，同会话多段命中只保留第一次；没返回的会话排在有效返回之后，等价于未召回。两条路都不调模型。

### `search`

每题另建一份启用 `isoDates` 和 `episode` 的库，每个会话一组。取行、筛行和投影与 `searchMemory` 一致。按预算装填前的组名次评测，只保留正分组，再按会话序号映射回原会话。

## 分题型结果

每格都是该题型、该排序下的平均值，n 是该格实际进入指标的题数。题型样本量不同时，不宜把小样本题型单独外推成整体结论。

<!-- generated:by-type -->
| 排序 | question_type | n | recall_all@5 | ndcg_any@5 | recall_all@10 | ndcg_any@10 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `bm25` | knowledge-update | 72 | 0.9861 (n=72) | 0.9763 (n=72) | 1.0000 (n=72) | 0.9784 (n=72) |
| `bm25` | multi-session | 121 | 0.7190 (n=121) | 0.8222 (n=121) | 0.8182 (n=121) | 0.8413 (n=121) |
| `bm25` | single-session-assistant | 5 | 1.0000 (n=5) | 1.0000 (n=5) | 1.0000 (n=5) | 1.0000 (n=5) |
| `bm25` | single-session-preference | 30 | 0.7667 (n=30) | 0.6518 (n=30) | 0.8333 (n=30) | 0.6766 (n=30) |
| `bm25` | single-session-user | 64 | 1.0000 (n=64) | 1.0000 (n=64) | 1.0000 (n=64) | 1.0000 (n=64) |
| `bm25` | temporal-reasoning | 127 | 0.8031 (n=127) | 0.8378 (n=127) | 0.8898 (n=127) | 0.8545 (n=127) |
| `bm25` | **总平均** | **419** | **0.8401 (n=419)** | **0.8705 (n=419)** | **0.9021 (n=419)** | **0.8832 (n=419)** |
| `fusion` | knowledge-update | 72 | 0.9583 (n=72) | 0.9654 (n=72) | 1.0000 (n=72) | 0.9729 (n=72) |
| `fusion` | multi-session | 121 | 0.7438 (n=121) | 0.8332 (n=121) | 0.8512 (n=121) | 0.8560 (n=121) |
| `fusion` | single-session-assistant | 5 | 1.0000 (n=5) | 0.9000 (n=5) | 1.0000 (n=5) | 0.9000 (n=5) |
| `fusion` | single-session-preference | 30 | 0.6667 (n=30) | 0.6108 (n=30) | 0.7667 (n=30) | 0.6459 (n=30) |
| `fusion` | single-session-user | 64 | 1.0000 (n=64) | 0.9853 (n=64) | 1.0000 (n=64) | 0.9853 (n=64) |
| `fusion` | temporal-reasoning | 127 | 0.8189 (n=127) | 0.8407 (n=127) | 0.8740 (n=127) | 0.8512 (n=127) |
| `fusion` | **总平均** | **419** | **0.8401 (n=419)** | **0.8663 (n=419)** | **0.9021 (n=419)** | **0.8799 (n=419)** |
| `literal` | knowledge-update | 72 | 0.5417 (n=72) | 0.6641 (n=72) | 0.5417 (n=72) | 0.6641 (n=72) |
| `literal` | multi-session | 121 | 0.0413 (n=121) | 0.1392 (n=121) | 0.0413 (n=121) | 0.1392 (n=121) |
| `literal` | single-session-assistant | 5 | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) |
| `literal` | single-session-preference | 30 | 0.0333 (n=30) | 0.0333 (n=30) | 0.0333 (n=30) | 0.0333 (n=30) |
| `literal` | single-session-user | 64 | 0.6094 (n=64) | 0.6094 (n=64) | 0.6094 (n=64) | 0.6094 (n=64) |
| `literal` | temporal-reasoning | 127 | 0.0630 (n=127) | 0.1164 (n=127) | 0.0630 (n=127) | 0.1162 (n=127) |
| `literal` | **总平均** | **419** | **0.2196 (n=419)** | **0.2851 (n=419)** | **0.2196 (n=419)** | **0.2850 (n=419)** |
| `hybrid` | knowledge-update | 72 | 0.6250 (n=72) | 0.7683 (n=72) | 0.6250 (n=72) | 0.7683 (n=72) |
| `hybrid` | multi-session | 121 | 0.0579 (n=121) | 0.2725 (n=121) | 0.0579 (n=121) | 0.2725 (n=121) |
| `hybrid` | single-session-assistant | 5 | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) | 0.0000 (n=5) |
| `hybrid` | single-session-preference | 30 | 0.1667 (n=30) | 0.1310 (n=30) | 0.1667 (n=30) | 0.1310 (n=30) |
| `hybrid` | single-session-user | 64 | 0.8125 (n=64) | 0.8036 (n=64) | 0.8125 (n=64) | 0.8036 (n=64) |
| `hybrid` | temporal-reasoning | 127 | 0.0866 (n=127) | 0.2139 (n=127) | 0.0866 (n=127) | 0.2136 (n=127) |
| `hybrid` | **总平均** | **419** | **0.2864 (n=419)** | **0.4077 (n=419)** | **0.2864 (n=419)** | **0.4076 (n=419)** |
<!-- /generated:by-type -->

## 空返回

空返回率使用相应排序实际跑到的全部非拒答题或拒答题，不使用召回指标分母。`bm25` 和 `fusion` 是完整排序工具，没有空返回门禁，不报这两个率。

<!-- generated:empty -->
| 排序 | 非拒答空返回率（越低越好） | 拒答空返回率（越高越好） |
| --- | ---: | ---: |
| `literal` | 312/470 = 0.6638 | 23/30 = 0.7667 |
| `hybrid` | 205/470 = 0.4362 | 15/30 = 0.5000 |
<!-- /generated:empty -->

## 首位错

首位错只针对非空返回的非拒答题。没有正确 user 会话的题一旦返回，也计入首位错。下表同时列出题型分层和总比例。

<!-- generated:first-wrong -->
| 排序 | question_type | 非空返回 n | 首位错 | 首位错率 |
| --- | --- | ---: | ---: | ---: |
| `literal` | knowledge-update | 58 | 1 | 0.0172 |
| `literal` | multi-session | 32 | 2 | 0.0625 |
| `literal` | single-session-preference | 5 | 4 | 0.8000 |
| `literal` | single-session-user | 39 | 1 | 0.0256 |
| `literal` | temporal-reasoning | 24 | 3 | 0.1250 |
| `literal` | **全部** | **158** | **11** | **0.0696** |
| `hybrid` | knowledge-update | 67 | 3 | 0.0448 |
| `hybrid` | multi-session | 71 | 11 | 0.1549 |
| `hybrid` | single-session-assistant | 1 | 1 | 1.0000 |
| `hybrid` | single-session-preference | 17 | 14 | 0.8235 |
| `hybrid` | single-session-user | 55 | 4 | 0.0727 |
| `hybrid` | temporal-reasoning | 54 | 11 | 0.2037 |
| `hybrid` | **全部** | **265** | **44** | **0.1660** |
<!-- /generated:first-wrong -->

## 附表：总平均的全部 k

完整精度及各题型的全部 k 见结果 JSON。

<!-- generated:all-k -->
| 排序 | 指标 | @1 | @3 | @5 | @10 | @30 | @50 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `bm25` | recall_any | 0.8305 | 0.9236 | 0.9523 | 0.9666 | 0.9905 | 1.0000 |
| `bm25` | recall_all | 0.2220 | 0.7709 | 0.8401 | 0.9021 | 0.9690 | 1.0000 |
| `bm25` | ndcg_any | 0.8305 | 0.8490 | 0.8705 | 0.8832 | 0.8948 | 0.8983 |
| `fusion` | recall_any | 0.7924 | 0.9260 | 0.9451 | 0.9594 | 0.9976 | 1.0000 |
| `fusion` | recall_all | 0.2053 | 0.7757 | 0.8401 | 0.9021 | 0.9928 | 1.0000 |
| `fusion` | ndcg_any | 0.7924 | 0.8523 | 0.8663 | 0.8799 | 0.8953 | 0.8962 |
| `literal` | recall_any | 0.3508 | 0.3556 | 0.3556 | 0.3556 | 0.3556 | 0.3556 |
| `literal` | recall_all | 0.1074 | 0.2196 | 0.2196 | 0.2196 | 0.2196 | 0.2196 |
| `literal` | ndcg_any | 0.3508 | 0.2861 | 0.2851 | 0.2850 | 0.2850 | 0.2850 |
| `hybrid` | recall_any | 0.5274 | 0.5394 | 0.5465 | 0.5465 | 0.5465 | 0.5465 |
| `hybrid` | recall_all | 0.1456 | 0.2792 | 0.2864 | 0.2864 | 0.2864 | 0.2864 |
| `hybrid` | ndcg_any | 0.5274 | 0.4064 | 0.4077 | 0.4076 | 0.4076 | 0.4076 |
<!-- /generated:all-k -->

## 耗时、内存与通路检查

<!-- generated:run-source -->
S 集为单次运行结果，结果 JSON 没有 `aggregation` 字段。oracle 一次跑完。下方复现命令使用 `--max-old-space-size=1536`。总耗时包含数据哈希、JSONL 读取、临时库写入与删除以及召回。RSS 是题间采样峰值，不是逐指令峰值。
<!-- /generated:run-source -->

<!-- generated:runtime -->
| 项目 | S 集 | oracle |
| --- | ---: | ---: |
| 总耗时（秒） | 256.203 | 10.407 |
| 采样 RSS 峰值（字节） | 222,359,552 | 130,994,176 |
| 采样 RSS 峰值（MiB） | 212.1 | 124.9 |
| Node | v24.21.0 | v24.21.0 |
| 平台 | win32 | win32 |
<!-- /generated:runtime -->

S 集各排序函数累计耗时如下；它与总耗时口径不同。

<!-- generated:ranker-ms -->
| 排序 | 排序函数累计耗时（秒） |
| --- | ---: |
| `bm25` | 0.977 |
| `fusion` | 13.940 |
| `literal` | 2.522 |
| `hybrid` | 4.725 |
<!-- /generated:ranker-ms -->

oracle 只用于检查通路，不代替 S 集结果。它的主表也直接从对应 JSON 生成。

<!-- generated:oracle-main -->
| 排序 | recall_all@5 | ndcg_any@5 | recall_all@10 | ndcg_any@10 |
| --- | ---: | ---: | ---: | ---: |
| `bm25` | 0.9928 (n=419) | 0.9954 (n=419) | 1.0000 (n=419) | 0.9954 (n=419) |
| `fusion` | 0.9928 (n=419) | 0.9954 (n=419) | 1.0000 (n=419) | 0.9954 (n=419) |
| `literal` | 0.2196 (n=419) | 0.2855 (n=419) | 0.2196 (n=419) | 0.2854 (n=419) |
| `hybrid` | 0.2864 (n=419) | 0.4141 (n=419) | 0.2864 (n=419) | 0.4141 (n=419) |
<!-- /generated:oracle-main -->

## 复现

<!-- generated:reproduce -->
```sh
node --max-old-space-size=1536 tools/eval-longmemeval.mjs \
  --data ../data/s.jsonl \
  --rankers bm25,fusion,literal,hybrid \
  --out docs/reports/longmemeval-s-results.json

node --max-old-space-size=1536 tools/eval-longmemeval.mjs \
  --data ../data/oracle.jsonl \
  --rankers bm25,fusion,literal,hybrid \
  --out docs/reports/longmemeval-oracle-results.json

node tools/render-longmemeval-report.mjs
node tools/render-longmemeval-report.mjs --check
```
<!-- /generated:reproduce -->

`--limit N` 只评测目标分组里的前 N 题，输入 SHA-256 仍按完整文件计算。`--sample N --seed S` 先应用 `--split`，再按题型轮流抽样，某型耗尽后由剩余题型继续补足。抽样要扫两遍 JSONL：第一遍流式收集目标组题目元数据，第二遍只处理选中题；此外还有一次完整文件的原始字节哈希。加 `--json` 时 stdout 只有 JSON，进度写 stderr。

## 局限

- LongMemEval 数据是英文；虚构单测虽含中文，但不能当中文基准结果，本轮没做中文译本。
- 只量会话级召回，不做端到端作答和判卷，不做 turn 粒度，也不检查最终证据节选。
- `fusion` 是语料内 PPMI 分布向量，不是真语义向量；本轮未加载 Ollama。
- 长会话必须拆成多条公开经历，结果包含这一接入方式的损失。
- 防编造门禁使空返回成为正常设计。召回低不等于作答一定错，空返回高也不等于最终系统更安全；本轮没有判卷数据支持那类结论。
- 单次实测没有置信区间，不做统计显著性声明。不同题型题数差异很大。
