# 端到端问答评测：复现 README 和 CHANGELOG 里的问答数字

> 2026-12-21 整理。工具是 `tools/eval-e2e.mjs`（实现在 `tools/lib/e2e-materials.mjs`、`tools/lib/e2e-qa.mjs`，提示原文在 `tools/e2e-prompts/`）。机器可读的结果在 [e2e-qa-results.json](e2e-qa-results.json)。
> 每个数都标了「实测」或「推算」；没做的写「没做」。

## 结论

README「实测与边界」那张表和 CHANGELOG 0.44.0 的 LoCoMo 数字，都是端到端问答：whale-memory 给材料，模型作答，再由模型判卷。原来的作答、判卷脚本不在仓库里，现在整理成了上面这个工具。用它的 `score` 子命令读当时的答卷和判卷文件，重算结果如下：

| 数字 | 出处 | 重算（实测） |
| --- | --- | --- |
| BM25 取前 10 段完整对话：答对率 90.02%，平均作答输入 28,898 tokens | README | 223.25/248 = 90.02%；28,898.2 tokens |
| 主动查询，英文 32,000 字符配置：答对率 89.31%，平均作答输入 7,892 tokens | README | 221.5/248 = 89.31%；7,891.8 tokens |
| LoCoMo 第 5 类 208 题：82.2% → 93.5% | CHANGELOG 0.44.0 | 171/208 = 82.21% → 194.5/208 = 93.51% |
| LoCoMo 第 1–4 类 223 题：85.4% 不变 | CHANGELOG 0.44.0 | 两臂都是 190.5/223 = 85.43% |

LongMemEval 的分题型结果、逐遍判对题数、按题胜负（主动查询好 10 题、差 13 题、平 225 题），都跟当时的判定文件一致（实测）。

下面几项也核过，都不调模型、不花钱（实测）：

- **作答材料**：用这个工具从数据重新生成。BM25 那臂跟当时冻结的材料文件逐字节相同。主动查询那臂要分两种情况：
  - 用当时建好的库渲染，跟冻结材料逐字节相同；
  - 从头建库，只有经历 id 末尾 4 位不同。当时建库用 `Math.random` 生成这 4 位后缀，现在的工具改成按写入时间算出固定后缀。把后缀去掉以后，两份逐字节相同。

  LoCoMo 的四份材料（该拦题、该放题 × 说明 A、N1）情况一样。各份材料的 sha256 见[自己核对](#自己核对不花钱)。
- **作答请求**：用**当时冻结的材料**，工具为每道题生成的作答请求，跟当时 16 套答卷记下的请求哈希逐条比对，3,708 条全部相同。16 套是 LongMemEval 8 套（每套 248 题）加 LoCoMo 8 套（每套 208 或 223 题）。这批冻结材料（主动查询那臂就是当时那批库渲染的）、库和答卷都没有公开。
- **从头建库时的范围**：BM25 那臂的材料跟当时逐字节相同，所以作答请求也相同：248 题的作答请求摘要（`run --dry-run` 打印的「作答请求摘要」）是 `e1a7aeb8c760527e8b469ad7cf9db73a20e2cb840cd39e1d463f942308212055`，跟当时 4 遍答卷算出的一样（实测）。主动查询那臂不同：材料里每条记录都带经历 id，从头建库时 id 末 4 位跟当时不同，作答请求跟当时**不会**逐字节相同（拿从头建库的材料去比当时的答卷，作答请求 0/248 相同，实测），只能比去掉 id 后缀以后的材料哈希；其余部分（记录正文、排序、装填、提示模板）都相同。
- **判卷请求**：拿当时的回答重新生成判卷请求，跟当时记下的哈希比对，3,708 条全部相同。判卷请求只依赖题目、参考答案和存下的回答，跟材料无关。
- **提示**：作答、判卷提示原样放进了仓库，每份都记了 sha256，工具读的时候会核。LongMemEval 的六份模板合起来算哈希，跟当时脚本从官方源码读出、记在冻结记录里的 `fe7689e3…` 一致。

**没做**：没用这个工具真调模型重跑，因为这次不花钱。所以别人用自己的密钥重跑时，结果会落在什么范围，只能参考下面[模型不确定性](#模型不确定性)一节。当时的答卷、判卷文件也没有放进仓库：每份都含模型回答全文，LoCoMo 那批还受 CC BY-NC 约束。要重算上面这几个数，需要那批文件。仓库提供的是能从头重跑的工具、逐字节可核的材料和提示，以及聚合结果。

## 这两轮测的是什么

### LongMemEval-S 留出集（README 那张表）

- **题目**：LongMemEval-S cleaned 共 500 题。按 sha256(question_id) 的第一位十六进制数分组，8–f 归留出集，共 248 题，其中拒答题 15 道（题号含 `_abs`）。开发集（0–7）用来选配置。README 那轮之前，留出集没有被任何一轮作答用过（独立核对扫过当时的 87 个答卷目录）；那轮是配置冻结之后对留出集的唯一一次确认。之后的事见[局限](#局限)：第 2d 阶段拿留出集的对话造过负题。
- **两臂**：
  - `bm25`：每段会话的 user 轮用空格连成一篇，按 BM25 排序，取前 10 段。打分用的分词跟主动查询档同一套（`packages/core/lib/search-tokens.js`）。这 10 段会话包括 assistant 轮，按日期排好，整段放进作答提示，格式照官方 `run_generation.py`（Python `json.dumps` 的默认输出）。
  - `search`：每题建一份库，user 和 assistant 的轮次都写进去，按会话分组，日期写成 ISO 格式。然后用检索核心 `searchRows` 渲染材料：英文，`limit` 10，`maxChars` 32000，装法 `top1whole`，结尾说明用 A。渲染出的整段文本放在官方作答模板的历史位置。
- **作答**：官方 cot 作答模板，`tools/e2e-prompts/longmemeval-reader.txt`。
- **判卷**：官方五种判卷模板，按题型选（拒答、时间、知识更新、偏好、其余），回复转成小写后含 `yes` 就算对。
- **模型和参数**：作答、判卷都用 `deepseek-flash`（接口返回的模型名）。温度 0，关思考（请求带 `thinking: {type: "disabled"}`）。作答 `max_tokens` 800，判卷 10。
- **遍数**：每臂 4 遍，每题取 4 遍的平均分，再按题相加。

### LoCoMo 第 5 类确认（CHANGELOG 0.44.0）

- **数据**：`locomo10.json`，10 段对话，1986 题。工具在运行时把它转成 LongMemEval 的形状：
  - 每个 session 是一段会话，按时间排序；
  - 每轮写成「说话人: 原文」，有图片说明的附在后面；
  - 两个人的轮次都记成 user（记成 assistant 会被渲染成「I said」，作答模型会当成是自己说的）；
  - 问题日期定为最后一段会话的第二天 12:00。
- **题目**：
  - 该拦题：第 5 类，sha256(题号) 第一位 0–7，共 208 题；
  - 该放题：第 1–4 类，第一位 0 或 1，共 223 题。

  第 5 类大多是把别人的事安到被问的人头上。
- **材料**：跟上面 `search` 臂一样（`top1whole`、32000），只换结尾说明：A 对 N1。
- **作答**：同上。
- **判卷**：
  - 该拦题用 `locomo-judge-adversarial.txt`，参考是官方的 `adversarial_answer`。这份提示是本项目写的。跑之前拿 80 条校准作答比过：设计者（Claude）先在不知道臂名、没看判卷结果的情况下逐条标对错，判卷跟这份标注一致 75 条（93.75%），之后冻结；
  - 该放题用 `locomo-judge-default.txt`，就是 LongMemEval 的默认判卷模板，参考是官方的 `answer`。

  两种判卷都要求回复整句恰好是 yes 或 no（去掉结尾标点），否则记为无法解析、算错。这一轮无法解析的有 0 条。
- **遍数**：每臂 2 遍。

## 数据来源和许可

- **LongMemEval**：代码和数据都是 MIT 许可（2026-12-21 联网核过：GitHub 仓库 `xiaowu0162/LongMemEval` 的 LICENSE，Hugging Face `xiaowu0162/longmemeval-cleaned` 的数据卡）。作答、判卷模板从官方脚本逐字取出，放在 `tools/e2e-prompts/`，声明见 `THIRD_PARTY_NOTICES.md`。数据不随仓库分发，取得和转换的方法见 [LongMemEval 报告的数据准备](longmemeval-zh.md#数据准备)。
- **LoCoMo**：仓库 `snap-research/locomo` 的 `LICENSE.txt` 是 CC BY-NC 4.0（2026-12-21 核过），只能做非商业用途。这里只做内部评测，数据不随仓库分发，工具运行时读你本地的 `locomo10.json`。
- **两轮实际用的数据文件**（实测）：

| 文件 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `s.jsonl`（`longmemeval_s_cleaned.json` 转成每行一题） | 256574761 | `7ccdc85797d46b6d75337fa6d4987d3ed0be6e5b69b7b797dfec0f46f58379a5` |
| `locomo10.json` | 2805274 | `79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4` |

## 完整命令

在仓库根目录运行。数据放在仓库同级的 `data/` 目录，产物放在同级的 `e2e/` 目录。`materials` 和 `score` 不调模型；`run` 不加 `--dry-run` 就会花钱。

### 1. 生成材料（不调模型）

```sh
# LongMemEval 留出集：BM25 前 10 段、主动查询（结尾说明 A，即 README 那轮）
node tools/eval-e2e.mjs materials --dataset=longmemeval --data=../data/s.jsonl --split=holdout --arm=bm25 --k=10 --out=../e2e/lme-bm25.jsonl
node tools/eval-e2e.mjs materials --dataset=longmemeval --data=../data/s.jsonl --split=holdout --arm=search --note=A --max-chars=32000 --packing=top1whole --stores=../e2e/stores-lme --out=../e2e/lme-search-A.jsonl

# LoCoMo：该拦题、该放题，结尾说明 A 和 N1（四份材料共用一份库目录，一段对话一份库）
for s in block pass; do for n in A N1; do
  node tools/eval-e2e.mjs materials --dataset=locomo --data=../data/locomo10.json --split=$s --arm=search --note=$n --stores=../e2e/stores-locomo --out=../e2e/locomo-$s-$n.jsonl
done; done
```

主动查询那臂要先建库：LongMemEval 每题一份，共 248 份；LoCoMo 每段对话一份，共 10 份。已有的库会直接沿用；库先写进临时目录再改名，所以中途停掉不会在正式位置留下写了一半的库。本机实测：LongMemEval 建 248 份库约 32 分钟（同时还跑着别的任务），LoCoMo 建 10 份库约 1 分钟。

### 2. 先估计，不发请求

```sh
export WHALE_E2E_ANSWER_MODEL=deepseek-flash WHALE_E2E_JUDGE_MODEL=deepseek-flash
node tools/eval-e2e.mjs run --dataset=longmemeval --data=../data/s.jsonl --materials=../e2e/lme-bm25.jsonl \
  --out=../e2e/runs/bm25-r1 --name=bm25 --repeat=1 --dry-run --price-input=<输入单价> --price-output=<输出单价>
```

- **不发请求**：`--dry-run` 一个请求也不发，写出 `dry-run.json`（汇总）和 `dry-run-requests.jsonl`（每题的请求哈希和估计 token），并打印「作答请求摘要」（全部作答请求哈希按材料顺序合成的一个 sha256）。BM25 那臂用 `deepseek-flash` 时摘要应是 `e1a7aeb8…2055`，跟当时的答卷相同（见[结论](#结论)）。
- **单价**：单位是美元每百万 token，按服务商当前的价格填。
- **token 估计**：按字数估。默认每 token 算 3.5 个字符（LongMemEval）或 3 个字符（LoCoMo），可以用 `--chars-per-token` 改。这两轮的实测是：LongMemEval 的 BM25 材料约 4.47 个字符一个 token，主动查询材料约 4.07，LoCoMo 约 3.28。默认值比实测小，再加上不计缓存命中，估出来的输入偏多（推算）：LongMemEval BM25 单遍估 927 万 token，实际作答加判卷约 727 万；LoCoMo 该拦、说明 A 单遍估 235 万，实际约 215 万。换了模型（分词不同）要自己核一下。
- **开关写法**：开关只认列出的那些。拼错、不认识的开关，该带值没带值，布尔开关写了 `true`/`false` 以外的值，都报错退出（退出码 2），不会当成真跑。`--dry-run` 和 `--dry-run=true` 一样。

### 3. 真跑

```sh
export WHALE_E2E_BASE_URL=https://api.deepseek.com   # 会拼上 /chat/completions；OpenAI 兼容接口都行
read -rs WHALE_E2E_API_KEY && export WHALE_E2E_API_KEY  # 只从环境变量读；这样输入不进 shell 历史。没有密钥就拒绝真跑
export WHALE_E2E_PRICE_INPUT=<输入单价> WHALE_E2E_PRICE_OUTPUT=<输出单价> WHALE_E2E_PRICE_CACHED_INPUT=<缓存命中单价>
for r in 1 2 3 4; do
  node tools/eval-e2e.mjs run --dataset=longmemeval --data=../data/s.jsonl --materials=../e2e/lme-bm25.jsonl --out=../e2e/runs/bm25-r$r --name=bm25 --repeat=$r --max-usd=1 --blind
  node tools/eval-e2e.mjs run --dataset=longmemeval --data=../data/s.jsonl --materials=../e2e/lme-search-A.jsonl --out=../e2e/runs/search-r$r --name=search --repeat=$r --max-usd=1 --blind
done
```

上面 `--max-usd=1` 是按 DeepSeek 当时的单价、全不命中缓存时单遍的花费（BM25 约 $1.13，主动查询约 $0.35）留的。换模型或单价变了，先用第 2 步估，再定上限。

- **单价和上限**：真跑必须给单价，没有单价就拒绝。花费上限 `--max-usd` 不给时默认 3 美元（跟原脚本一样）。上限有三点要知道：
  - 按目录累计：同一目录续跑时，以前记下的花费也算在里面；到了上限想接着跑，就把 `--max-usd` 调高；
  - 每个请求发出之前，按最坏情况预留额度：输入按字数估，输出按写满 `max_tokens` 算。已记的花费、在途请求的预留、这个请求的预留，加起来超过上限就先等在途的回来；没有在途的还超，就整批停下（退出码 3）。所以并发时也不会超过上限；
  - 接口不返回 usage 时，按字数估这次的花费（输入按提示字数，输出按回复字数），在 `calls.jsonl` 里标 `usdEstimated`，照样计入上限；日志会写有几次是估的。
- **目录**：一个目录只放一个配置的一遍。配置包括数据集、配置名、第几遍、两个模型名、参数、提示和材料的 sha256、数据文件的 sha256。
- **续跑**：中途断了（报错、Ctrl+C、被杀、内存不够被系统回收），重跑同一条命令就会接着跑。已经作答的题不再请求作答，已经判卷的题不再请求判卷。
  - 跑的时候目录里有 `run.lock`，里面记着进程号、机器名和时间。重跑时，如果锁是同一台机器上一个已经不在的进程留下的，就当旧锁接管，日志里会说一句；
  - 那个进程还在，或者锁是别的机器留下的、看不懂的，拒绝续跑（退出码 4）。确认没有进程在跑这个目录以后，删掉 `run.lock` 再跑；
  - 已有作答的请求哈希跟这次算出来的不一样，或者配置变了，也拒绝续跑（退出码 4），需要换一个目录。
- **顺序**：先把所有题作答完，再判卷。加 `--answer-only` 只作答；之后去掉它，跑同一条命令，就只补判卷。
- **结果文件**：每题写一行。`answers.jsonl` 记作答请求哈希、请求体 sha256、回答、`finish_reason`、`system_fingerprint` 和 usage；`judged.jsonl` 记判卷请求哈希、原始回复、判定和 usage。`calls.jsonl` 记每次成功的调用和花费，`errors.jsonl` 记失败的题，`progress.json` 记这次的进度、花费和停下的原因。
- **出错**：429 和 5xx 会等一会儿重试。400、413、422 只记在那一题上（比如某题太长），别的题照跑。401、402、403、404 这类鉴权、余额、地址问题会让整批停下。回包写进文件之前，会先把密钥打码，再截断。
- **退出码**：还有题没跑完时是 3。`--blind` 只是不打印判对了几题。
- **关思考**：请求默认带 DeepSeek 的 `thinking: {type: "disabled"}`。别家接口不认这个参数时，设 `WHALE_E2E_THINKING=omit`，请求就不带它。

LoCoMo 也是同样的写法：`--dataset=locomo --data=../data/locomo10.json`，材料换成上面那四份，每份跑 `--repeat=1` 和 `--repeat=2`。

Windows 的 cmd 用 `set 变量=值` 设环境变量；PowerShell 用 `$env:变量="值"`，密钥可以用 `Read-Host -AsSecureString` 读入，免得留在历史里。命令里的 `\` 续行要合成一行。

### 4. 计分

```sh
node tools/eval-e2e.mjs score --dataset=longmemeval --data=../data/s.jsonl --materials=../e2e/lme-bm25.jsonl \
  --arm=bm25=../e2e/runs/bm25-r1,../e2e/runs/bm25-r2,../e2e/runs/bm25-r3,../e2e/runs/bm25-r4 \
  --arm=search=../e2e/runs/search-r1,../e2e/runs/search-r2,../e2e/runs/search-r3,../e2e/runs/search-r4 \
  --out=../e2e/score-lme.json
```

- **题集**：`--materials` 给任一臂的材料文件，只用来取题号；两臂的题号相同。哪个目录缺题（缺作答或缺判卷），就报出来并以退出码 3 结束，不计分。确实只想算已有的题，加 `--allow-missing`，这时只算每个目录都有的题，缺的题号写在结果的 `missing` 里。作答或判卷文件里同一题出现两行，直接报错，不会悄悄取其中一行。
- **口径**：每遍判对记 1，判错或无法解析记 0。每题取各遍的平均分，按题相加，再除以题数，就是答对率。给了 `--data` 就分题型列出，拒答题（题号含 `_abs`）单列。这个口径跟当时的判定脚本一致。日志里还会写无法解析几次、作答被 `max_tokens` 截断几次。
- **平均作答输入**：所有遍、所有题最终那次作答请求的 `usage.prompt_tokens` 的平均值，不含判卷、建库和输出。
- **两臂比较**：给两个 `--arm`，就输出第二臂减第一臂的差，以及按题统计的好、差、平各几题。
- **花费**：加 `--price-*` 时，按给的单价把目录里 `calls.jsonl` 记下的全部调用折成花费（推算），重答、重试的也算进去。
- **旧目录**：当时的目录也能读，作答和判卷放在两个目录时写成 `作答目录::判卷目录`。

### 5. 核对请求（不调模型）

```sh
node tools/eval-e2e.mjs verify --dataset=longmemeval --data=../data/s.jsonl --materials=../e2e/lme-bm25.jsonl \
  --answers=../e2e/runs/bm25-r1 --answer-model=deepseek-flash --judge-model=deepseek-flash
```

`verify` 拿材料和数据重新生成每题的作答请求，跟答卷里记的请求哈希比对；再拿答卷里的回答重新生成判卷请求，跟判卷里记的哈希比对。材料里的每一题都要有作答和判卷，缺题、没有判卷文件都算不通过（退出码 1）；只核作答时加 `--answer-only`。第一节里的 3,708 条请求，是拿**当时冻结的材料**和当时的答卷这样核的；从头建库的主动查询材料去比当时的答卷，作答请求不会相同（见[结论](#结论)）。

## 提示：用了哪些，旧提示和现在差在哪

| 文件 | 来源 | sha256 |
| --- | --- | --- |
| `longmemeval-reader.txt` | 官方 `run_generation.py`，cot 作答模板 | `9e2b3110…ab2c` |
| `longmemeval-judge-default.txt` | 官方 `evaluate_qa.py`，默认（单会话、多会话） | `fba020ba…e5bc` |
| `longmemeval-judge-temporal.txt` | 同上，时间推理 | `8d33a5fd…c273` |
| `longmemeval-judge-knowledge-update.txt` | 同上，知识更新 | `183a9b3a…afac` |
| `longmemeval-judge-preference.txt` | 同上，偏好 | `741ee3bc…aa9b` |
| `longmemeval-judge-abstention.txt` | 同上，拒答 | `5c0b365a…050b` |
| `locomo-judge-adversarial.txt` | 本项目写的，该拦题判卷，校准后冻结 | `d3a16a37…c9cf` |
| `locomo-judge-default.txt` | 官方默认判卷模板，`{}` 换成具名占位 | `59fe0f3d…caa2` |

完整的 sha256 写在 `tools/lib/e2e-qa.mjs` 的 `PROMPTS` 里。提示文件按 LF 换行钉死（`.gitattributes`）。如果检出时被改成了 CRLF，sha256 会对不上，工具会拒绝运行。有几份提示照官方原文带着行尾空格（`git diff --check` 会提示），编辑器保存时自动删掉行尾空格，sha256 同样会对不上；改提示之前先想清楚，这些文件不要用编辑器保存。

README 说那轮用的是「旧版英文提示」。作答和判卷模板都是官方模板，一直没变。变的是 whale-memory 交出的材料末尾那句说明：

- **README 那轮（说明 A）**：These records were found by wording and are listed by time.
- **0.44.0 起英文 `memory_search` 的默认（说明 N1）**：These records were found by wording and are listed by time. They are the only evidence: if the question asks for a fact, name, number, or event that the records neither state nor let you work out from what they state, say the records do not contain it rather than assuming zero or guessing. You may summarize, compare, count, calculate, and combine what the records state.

其余部分都一样：开头那句「The following are original records…」、装法 `top1whole`、32000 字（0.44.0 起这就是英文默认）。N1 比 A 长约 313 个字符，这部分算在 `maxChars` 里，所以同样的预算下能放下的记录可能少一点。`--note=N1` 生成的材料，就是现在 `searchMemory(dir, query, { lang: 'en' })` 交出的 `text`，`tests/eval-e2e.test.mjs` 逐字比过。

N1 在 LongMemEval 留出集上没跑过端到端（没做）。它是在第 2d 阶段按预注册选中的：比的是开发集的能答题，加上一个「同库缺槽」负题池。这个负题池是从开发集和留出集两边的对话造的，进了选说明句那一轮的 130 道负题里，有 65 道的题号属于留出集。之后又拿没参与选择的 LoCoMo 第 5 类确认了一次，也就是上面那组 82.2% → 93.5%。

## 重算结果（实测）

LongMemEval-S 留出集 248 题，各 4 遍：

| 题型 | 题数 | BM25 前 10 段 | 主动查询（说明 A） |
| --- | ---: | ---: | ---: |
| 单会话·用户 | 30 | 30（100.00%） | 30（100.00%） |
| 单会话·助手 | 24 | 23.5（97.92%） | 23（95.83%） |
| 单会话·偏好 | 19 | 15（78.95%） | 15（78.95%） |
| 多会话 | 61 | 50（81.97%） | 49.75（81.56%） |
| 时间推理 | 59 | 53.25（90.25%） | 52.75（89.41%） |
| 知识更新 | 40 | 37.75（94.38%） | 38.75（96.88%） |
| 拒答 | 15 | 13.75（91.67%） | 12.25（81.67%） |
| **合计** | **248** | **223.25（90.02%）** | **221.5（89.31%）** |
| 逐遍判对题数 | | 221、223、223、226 | 218、223、223、222 |
| 平均作答输入 | | 28,898 tokens | 7,892 tokens |

LoCoMo，各 2 遍：

| 题 | 题数 | 说明 A | 说明 N1 | 平均作答输入（A / N1） |
| --- | ---: | ---: | ---: | ---: |
| 第 5 类（该拦） | 208 | 171（82.21%） | 194.5（93.51%） | 9,863 / 9,836 tokens |
| 第 1–4 类（该放） | 223 | 190.5（85.43%） | 190.5（85.43%） | 9,886 / 9,858 tokens |

CHANGELOG 里的区间（第 5 类 [+7.9, +14.2] 个百分点，第 1–4 类 [−2.2, +2.2]）是按题配对重抽样得到的。`score` 不算区间，只给差值和按题胜负：第 5 类 N1 好 39 题、差 0 题；第 1–4 类好 5 题、差 4 题。

## 花费（推算）

下面的 token 数是从当时的 usage 加出来的（实测）。美元数用当时脚本记账的单价折算（推算）：每百万 token，输入未命中缓存 $0.15，命中缓存 $0.003，输出 $0.60。服务商的价格会变，跑之前请用 `--dry-run` 和当前单价重新估。

| 这一轮 | 作答输入（其中命中缓存） | 作答输出 | 判卷输入 / 输出 | 按当时单价 | 全不命中缓存 |
| --- | ---: | ---: | ---: | ---: | ---: |
| LongMemEval BM25，4 遍 | 28,667,020（21,763,006） | 259,079 | 403,281 / 992 | $1.31 | $4.52 |
| LongMemEval 主动查询，4 遍 | 7,828,668（5,724,222） | 255,002 | 399,195 / 992 | $0.54 | $1.39 |
| LoCoMo 第 5 类 A + N1，各 2 遍 | 8,194,916（4,846,428） | 226,049 | 356,883 / 832 | $0.71 | $1.42 |
| LoCoMo 第 1–4 类 A + N1，各 2 遍 | 8,806,042（5,199,054） | 214,363 | 324,420 / 892 | $0.73 | $1.50 |

- **合计**：LongMemEval 两臂约 $1.85，跟当时记的账一致；全都不命中缓存时约 $5.90。LoCoMo 正式那段约 $1.44，全不命中时约 $2.92。当时 LoCoMo 还有 80 条校准作答和判卷，这里没算进去。
- **缓存**：缓存命中很多，是因为同一份材料重复跑了 4 遍或 2 遍，前缀相同。只跑 1 遍、或者换一家服务商，命中会少很多，要按「全不命中」那一列估。
- **单遍**：花费约是上表的四分之一（LongMemEval）或二分之一（LoCoMo），但缓存会少。

## 模型不确定性

- **温度 0 也会变**：温度 0 不能保证同一个请求每次的回答都一样。这四遍里，作答请求的哈希逐题相同，接口返回的 `system_fingerprint` 也一直是同一个值，可每遍判对的题数还是在变：BM25 在 221–226 之间，主动查询在 218–223 之间（实测）。所以各跑 4 遍取平均。两臂相差 −1.75 题（−0.71 个百分点），还在单遍浮动的范围里。
- **按题看**：248 题里有 225 题两臂的平均分相同（实测）。
- **服务端会更新**：以后再跑，模型服务端可能已经更新过，结果不一定还落在这个范围里。工具在 `answers.jsonl`、`judged.jsonl` 和 `calls.jsonl` 里记了每次调用的 `system_fingerprint`，可以跟当时的值对照；当时 LongMemEval 留出集那 8 套的作答、判卷调用，指纹都是 `73542ed2c8053d571c85d712aa4ac397`。
- **LoCoMo 只跑了 2 遍**：浮动比 LongMemEval 那组大。CHANGELOG 用按题重抽样的区间说明差异，第 5 类的区间下限是 +7.9 个百分点。

## 局限

- **同一个模型作答又判卷**：作答和判卷都是 `deepseek-flash`，判卷可能偏向它自己的说法。LongMemEval 这轮没有用别家模型或人工复核判卷（没做）。LoCoMo 该拦题的判卷提示只跟设计者（Claude，也是模型）的盲标比过，一致 93.75%，没有人工标注；该放题的判卷没有另做校准。
- **判卷口径宽松**：LongMemEval 沿用官方脚本，判卷回复里只要出现 `yes` 就算对。判卷的 `max_tokens` 是 10，实际回复基本只有 yes 或 no。
- **留出集已经不干净**：README 那轮之前，留出集没被任何一轮作答用过，所以 README 那组数不受影响。但那轮之后，第 2d 阶段拿留出集 248 题的对话造了负题（删掉证据、改成答不了的问题），跟开发集的负题合在一起选结尾说明，其中 65 道进了选 N1 的那一轮。所以这 248 题已经间接参与过选择，不能再当没碰过的留出集用。
- **作答会被截断**：作答 `max_tokens` 是 800，有少数回答没写完就被截断（`finish_reason` 是 length）。LongMemEval 各 992 次作答里，BM25 截断 25 次，主动查询 17 次；LoCoMo 该拦题说明 A 截断 4 次，该放题说明 N1 截断 1 次，其余 0 次（实测）。截断的回答照样判卷。
- **只有英文**：中文同条件的端到端对照没做。
- **只覆盖这一种用法**：这两轮只量了「把材料整段放进作答提示」。模型自己调用 MCP 的 `memory_search` 时，还要看工具说明和调用策略，这部分没量过（没做）。

## 跟当时脚本不一样的地方

当时用的是 `qa4.mjs`（LongMemEval）、`qa5.mjs --reader-only` 加 `judge-adv.mjs`（LoCoMo），材料由一个内部的评测脚本生成。整理进仓库时改了下面这些地方。用当时冻结的材料时，这些改动都不影响请求内容（3,708 条请求哈希相同）；从头建库时，主动查询那臂的作答请求会因为经历 id 后缀不同而跟当时不同，见最后一条和[结论](#结论)：

- **接口和密钥**：接口地址、密钥、作答模型、判卷模型都改从环境变量读，仓库里不放密钥。去掉了 DeepSeek 专用的「高峰时段停下」和写死的单价；单价改由参数或环境变量传，只用来估算和设上限。请求体的 `thinking` 参数可以选择不带。
- **流程**：原来每题作答完马上判卷（LongMemEval），或者作答、判卷分两个脚本跑（LoCoMo）。现在一律先作答完，再判卷，可以只作答。
- **判卷顺序**：LoCoMo 原来按随机种子打乱顺序、盲判。顺序不影响请求内容；现在按材料顺序并发判卷，盲跑只是不打印判对数。
- **作答检查**：LoCoMo 原来判卷前会检查回答有没有复述 N1、N2 说明里的特有句子，有就整套拒判。那是比较说明变体时的防泄盲规则，这里没有搬，这一轮也没触发过。
- **空回答**：qa4 会把空回答存下来照样判卷，这两轮没出现过空回答。现在空回答记为失败，下次续跑时重答。
- **请求体哈希**：每次请求体的 sha256 都会记下来（`bodySha256`，跟 `judge-adv.mjs` 的 `requestSha256` 同一个算法）。作答请求另记原脚本的哈希（`answerRequest`），用来跟当时的答卷比对。
- **去掉的功能**：qa4 的合成拒答题、`--ids` 选题、`--hashes-only`，这两轮都没用到。只算哈希的需求，现在由 `run --dry-run` 和 `verify` 代替。
- **出错时的处理**：原来除 429、5xx 之外的 4xx 都让整批停；现在 400、413、422 只记在那一题上，别的题照跑。回包先打码再截断（原来是先截断）。
- **花费上限**：原脚本按 DeepSeek 写死的单价算，默认 $3，只在取下一题前检查。现在单价必须给，默认仍是 $3，但发每个请求之前按最坏情况预留额度，接口不返回 usage 时按字数估。
- **开关**：原脚本收下任何 `--名字=值`；现在不认识的开关直接报错。
- **库的经历 id**：当时建库用 `Math.random` 生成经历 id 的 4 位后缀，现在按写入时间算出固定后缀。从头建库得到的材料因此可以逐字节复现，跟当时冻结的材料只差这 4 位（见下一节）。但这 4 位写在材料里、会进作答提示，所以从头建库时主动查询那臂的作答请求跟当时不同；同一版代码下，别人从头建库的作答请求应该跟我们从头建库的相同（说明 A、`deepseek-flash` 时作答请求摘要是 `fb345723dbbb118e85611735cef307adbdc7ded03a14b91048726fd9fbedccb4`）。
- **沿用已有的库**：沿用时会看库里的 `store.json`。不是这个工具建的库（比如当时那批），或者建库设置不同，都会在日志里提醒。
- **BM25 名单**：当时用的是另一条分支上的参照实现，现在用主干的 `search-tokens.js`。留出集 248 题的名单逐字节相同（实测）。

## 自己核对（不花钱）

有数据就能核下面这些。「从头建库」那一列是这个工具（加进仓库的这一版代码）的输出。同一份数据、同一版代码，换一台机器生成也应该逐字节相同，但没在别的机器上试过。同一台机器上核过两次：LoCoMo 该拦题、说明 A 重建一次，逐字节相同；换到 America/Los_Angeles 时区再重建，也逐字节相同（实测）。LongMemEval 那份只建过一次。「去掉 id 后缀」那一列是把文本里的 `exp_` 加 12 位 id 截成 `exp_` 加前 8 位以后的 sha256，三列之间用它来比。

这里能核的是材料。作答请求只有 BM25 那臂能跟当时逐条对上（作答请求摘要 `e1a7aeb8…2055`）；主动查询那臂从头建库时作答请求跟当时不同，原因见上一节。

| 材料 | 当时冻结的文件 | 去掉 id 后缀 | 本工具从头建库 |
| --- | --- | --- | --- |
| LongMemEval BM25 前 10 段 | `c8a0eca589b5…2f5a15` | （不含 id） | 跟冻结文件相同 |
| LongMemEval 主动查询，说明 A | `b38fa79fa520…31d6a3` | `ebd72b7ea29b…dc5be3` | `0518c9e1ab92…ca8090` |
| LoCoMo 该拦，说明 A | `259a3edc6ac7…a329ce` | `cabb51527d7f…f1ef7d` | `aba4847eda6c…133be4` |
| LoCoMo 该拦，说明 N1 | `5397d4b1eae9…6480a0` | `5c6ceddb5dd8…24dad2` | `8c1e773aa342…6f8da9` |
| LoCoMo 该放，说明 A | `d50fc51f29a8…315681` | `373b2d65c0ca…23533e` | `25c1a4de6ea7…9ffb25` |
| LoCoMo 该放，说明 N1 | `c62c62abf7f7…83db14` | `c039dec6734a…b3762d` | `ff90604f29e0…e6624f` |

**要用哪一版代码**：上表是提交 `f63648b` 的输出。之后的版本把多行原文的续行缩了四格（见 CHANGELOG），主动查询那几份材料的哈希不会再对得上；要逐字节核对，先切到 `f63648b`。BM25 那份不受影响。

完整的 sha256 在 [e2e-qa-results.json](e2e-qa-results.json) 里。那份 JSON 是汇总出来的：`score` 段落用当时的臂名（LongMemEval 的 base 就是本文的 BM25，tw32 就是主动查询），逐遍结果只留序号，不留本机目录名。`materials` 子命令生成材料后，会把文件的 sha256 和去掉 id 后缀后的 sha256 一起打印出来，直接对照就行。
