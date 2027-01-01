# 工业规划实验室 · 离线 CLI

本包用正式 L2 模块复评固定候选。`smoke` 是四道合成机制题，采用 `computed` 口径。每题独立直调一次、经适配器调用一次，共八次调用，分母仍是四。**预期命中**表示正确识别了该题，工程是否达标另计。反例命中也保留未达标结论。

没有连接游戏或启动 MCP 的步骤。试题来自仓库的 [布线测试](../mcp-server/test/industrialRoutes.test.mjs) 和 [逐机供煤测试](../mcp-server/test/industrialPower.test.mjs)。它们没有覆盖 BEN-04-01 正式基准、整厂联合选址与评分、成品实测回核、四线资源竞争、施工或连续三窗。所有者本人实测放行另行登记。

## 准备一次，运行四题

从仓库根目录使用 Node.js 22.15 以上的 22.x 或 23.5 以上版本，建议 Node.js 24。加载器使用 `node:module` 的同步解析钩子。下列示例在 MSI 安装的 PowerShell 7 中执行。

本机须已有与 [MCP 锁文件](../mcp-server/package-lock.json) 一致的 TypeScript、Node 类型、`undici-types`、`zod` 和本分支 `@mindustrymcp/planning-core`。默认读取 `mcp-server/node_modules`。若任务树没有安装目录，可以将 `INDUSTRIAL_LAB_DEPS` 指向另一份同版本安装的 **node_modules 目录**，或仅对 `prepare` 使用 `--deps "目录"`。测试也读取该环境变量。目录联接目标须与当前分支的 planning-core 包元数据、JS 和声明文件逐字节相同。缺依赖时会列出包名和影响范围，不安装任何依赖。

```powershell
$cli = 'industrial-lab/src/cli.mjs'
# 可选，填入已有安装目录。使用本树默认依赖时无需设置。
# $env:INDUSTRIAL_LAB_DEPS = '已有依赖目录的绝对路径'
$prepared = node $cli prepare | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw '准备构建失败' }
$A = $prepared.build
$events = node $cli verify --suite smoke --build $A | ForEach-Object { $_ | ConvertFrom-Json }
$exitCode = $LASTEXITCODE
$events | Where-Object event -eq 'case' | Format-Table id, hit, inputs, delivery, replay
$summary = $events[-1]
$summary
$batch = $summary.batch
Get-Content -LiteralPath $summary.report
```

命令逐行输出 JSON。`started` 给出实际构建与批次 ID，`worker` 给出当前题号、路径和进程号，`case` 提供逐题复跑命令，`finished` 包含退出码、数量、报告路径。需要实时看进度时直接运行 `node $cli verify --suite smoke --build $A`。普通 `prepare` 不改变默认选择，只有显式 `prepare --select` 后才可省略 `--build`。运行、复跑和报告均不会隐式编译或替换损坏的版本。

| 题号 | 运行前的独立预期（速率均为件/游戏秒） |
| --- | --- |
| `copper-positive` | 两钻各 3，目标 5，独立核心端口可交付 6。 |
| `copper-negative` | 同快照、同目标，仅改变汇流路径。共用主干从 (12, 6) 开始，意向 6、容量 4、实分 2 + 2，缺 1。支路合法，供电不适用。 |
| `silicon-positive` | 单炉煤 1.5、沙 3。两台机组上游与送达均为 0.5、0.5，稳定出力各 60 power/s，电网余量 90 power/s。 |
| `silicon-negative` | 同一组线路和电网，切换钻位事实。上游 0.7、0.3，正式送达 0.5、0.3。`INSUFFICIENT_COAL` 必须指向 `generator-2-coal`，机组 2 需 0.5、可用 0.3、缺 0.2、稳定出力 0。 |

预期 `$exitCode` 为 0，`total=executed=hits=4`，`exceptions=mismatches=unrun=0`，`inputsMet=2`，`deliveriesMet=1`。两道硅题均无成品入核读数，交付为 `unknown`，缺口为 `null`。不把支路 J 相加当作整厂分。固定候选未调用搜索器，预算为 0，耗时只表示调用和核验开销。

## 两个可手改的小实验

`--out` 必须是工作区、构建和批次记录之外的**新文件**，父目录须已存在。以下步骤在临时目录中创建用户自己的导出件。重复试验请创建新目录。自定义 `run` 只给工程结论，`hit=null`。正常识别供料不足时退出码仍为 0。

```powershell
$edit = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('lab-' + [guid]::NewGuid().ToString('N')))
$copper = Join-Path $edit.FullName '铜 原件.json'
$silicon = Join-Path $edit.FullName '硅 原件.json'
node $cli export --suite smoke --case copper-positive --build $A --out $copper
node $cli export --suite smoke --case silicon-positive --build $A --out $silicon
node $cli run --input $copper --build $A
node $cli run --input $silicon --build $A

$cu = Get-Content -LiteralPath $copper -Raw | ConvertFrom-Json
$cu.parameters.targetRate.numerator = 5
$cu5 = Join-Path $edit.FullName '铜 目标5.json'
$cu | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $cu5 -Encoding utf8
node $cli run --input $cu5 --build $A

$si = Get-Content -LiteralPath $silicon -Raw | ConvertFrom-Json
$si.parameters.preset = 'uneven'
$uneven = Join-Path $edit.FullName '硅 逐机限流.json'
$si | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $uneven -Encoding utf8
node $cli run --input $uneven --build $A
```

铜的手改例子从正例模板派生，默认选 `shared` 和目标 4，便于只改一个数。两次供给均为 6、可交付均为 4，目标从 4 升至 5 后缺口从 0 变成 1。固定铜题的目标始终为 5。硅的 `balanced`、`uneven` 各自提供可回验的钻位事实。仅编辑 `parameters.assumedUpstream` 为两个数字会得到假设试算，不能用手填分配覆盖正式送达。

### 完整导入、缺沙与来源

加 `--full` 会导出所选固定题的原始条件和完整候选。内含同帧工业快照、请求、配方、电力事实、容量和线路。只接受 JSON 数据。`origin` 可以为 `candidate`、`hand-drawn` 或 `external`，只说明布局来源，不参与评分。没有模板引用的完整输入只标记外部来源，快照摘要可检错，不能证明真实游戏出处。

```powershell
$full = Join-Path $edit.FullName '硅 完整候选.json'
node $cli export --suite smoke --case silicon-positive --full --build $A --out $full
node $cli run --input $full --build $A
$doc = Get-Content -LiteralPath $full -Raw | ConvertFrom-Json -Depth 100
$doc.origin = 'hand-drawn'
$doc.input.routes = @($doc.input.routes | Where-Object demandId -ne 'smelter-sand')
$noSand = Join-Path $edit.FullName '硅 缺沙.json'
$doc | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $noSand -Encoding utf8
node $cli run --input $noSand --build $A
```

只删沙路时，其余三路可全部满足，报告必须列出缺失 `smelter-sand`，完整覆盖为 3/4。正式需求按目标、用途、物料、接收实体和序号展开，实际接收端口还会和候选核对。硅炉的煤和沙必须到达同一座炉。钻头和供煤线路始终来自同组正式候选。

仅改布局时保留 `input.snapshot` 原件、`snapshotId` 与 `replayDigest`。矿区假设可在外层添加 `"terrainEdits":[{"x":1,"y":3,"oreName":"lead","oreHardness":1}]`。原件与补丁分开存放，原条件的支路数值仅供参考。这个补丁会使 `generator-1-coal` 的钻位和运输证据失效，派生供给和供电标为未知。要验证新矿区，须重新提供匹配的原生完整快照、主导矿种、有效矿格、硬度、钻速、足迹、出口、运量及设施事实。不能修改快照后沿用旧摘要或只重算摘要冒充原件。

## 单题复跑、摘要再生和取消

```powershell
node $cli replay --batch $batch --case silicon-negative
$rebuilt = Join-Path $edit.FullName '重新生成的摘要.md'
node $cli report --batch $batch --out $rebuilt
Get-FileHash -LiteralPath $summary.report,$rebuilt -Algorithm SHA256
```

复跑产生新批次，用原先冻结的构建、输入、配置、种子和预期，保留父批次与证据摘要。即使选中了其他版本，也只能用原构建复跑。报告再生只读已保存的 JSON，不启动工作进程，证据完整时两份 Markdown 的 SHA-256 相同。单题记录缺件会标明无法复核。整个构建失效时仍可直接查看已有 JSON 与 Markdown，禁止用另一构建补写。

取消需在运行中进行。先在终端一直接运行 `node $cli verify --suite smoke --build $A`。终端二使用相同数据根，运行 `node industrial-lab/src/cli.mjs cancel --batch <刚打印的批次ID>`，将占位符换成 `started.batch` 的值。协调器停止派发，通知当前工作进程，超时仅结束自己启动的该子进程。退出并保存状态后才确认。已完成项保留。若四题已跑完，不会追溯取消。下方测试用独占副本的同步点稳定复现两种退出路径。

| 退出码 | 含义 |
| --- | --- |
| 0 | 操作成功。内置验收和内置题复跑要求全部预期命中，取消请求也要求收到终态确认。 |
| 1 | 题目不符预期、单题损坏或工作进程执行失败。 |
| 2 | 参数、版本、构建、清单或整批运行条件无效。 |
| 3 | 执行中的批次已取消。 |

## 全量验收、回归和续跑

沿用上文准备的第二批构建。Agent 可逐行读取 JSON 事件，用 `started.batch` 跟踪进度，按 `case.replay` 单题复跑，最后检查 `finished.exitCode`、`mechanisms` 和 `m1`。

```powershell
$events = node $cli verify --suite full --build $A | ForEach-Object { $_ | ConvertFrom-Json }
if ($LASTEXITCODE -ne 0) { throw '全量验收失败，查看逐题事件和报告' }
$result = $events[-1]
$result | Format-List
Get-Content -LiteralPath $result.report
node $cli replay --batch $result.batch --case graphite-negative
node $cli replay --batch $result.batch --case m1-02-graphite-press
node $cli verify --suite full --build $A --baseline $result.batch --thresholds '{"m1-01-copper-mine-to-core":{"tiles":0}}'
```

- 新机制题共八题。铅线误选主产铜的合法钻位时，须定位 `north`、`(12,10)` 和 `ORE_MISMATCH`。石墨固定压机及供煤，离线合成读数从 16/30 降至 15/30 件/秒，正式交付评价应报告缺口 1/30。没有真实断点证据，回核路径定位待接入。
- 旧 M1 四题单列。首次全跑从仓库 [原样本](../mcp-server/test/fixtures/l2-m1) 读取，按清单摘要锁定并保存完整输入。验收对象是指定矿物入核。两路各调用一次 `solveFixture`，预算 36、确定性、六策略、端到端、公平模式、时限 10000 ms。搜索耗尽预算与候选合法、达标、已评分可同时出现。参考 J 来自版本 `4f0d2c7`。三层消融在测试中独立计时。
- `--baseline` 接受同套件已通过的第二批批次。变题单列。材料、占地、J、同环境调用耗时变化默认告警。阈值为按题、按指标允许的最大增量，键名见尝试 JSON 的 `metrics.metrics`。示例禁止指定题增加占地。环境不同仅展示耗时，原达标退化或缺必测证据始终失败。
- 在另一终端取消全量批次后，或协调器异常退出后，用 `node industrial-lab/src/cli.mjs resume --batch <原批次ID>`。复核原构建与清单，等待旧进程退出，独占续跑中断及未运行项。已完成、明确失败和预期不符项原样保留。每次尝试独立编号，续跑摘要为 `report-N.md`。重复续跑返回既有退出码。原始首批构建仍可运行 smoke、复跑及再生摘要，无法追加第二批功能。

## 存储、复核和验证

Windows 默认数据根为 `%LOCALAPPDATA%\MindustryMCP\industrial-lab`，也可预先设置 `INDUSTRIAL_LAB_HOME` 到工作区外的独立目录。测试仅使用各自的临时目录。切换数据根后要同时保留原批次和它引用的构建。实验室不自动清除引用。

- `builds/<构建ID>/manifest.json` 记录源码文件内容摘要、编译配置、编译器、锁文件、包版本、实际 ESM 解析关系、产物和运行依赖。隔离编译仅包含 L2 入口的源码闭包。准备后不依赖工作区 `dist`、编译器或目录联接。构建 ID 对清单内容寻址，重复准备同一内容复用同一份实体。
- `batches/<批次ID>/manifest.json` 记录版本、环境、任务清单、输入、预期及其摘要。`state.json` 由唯一协调器原子更新。`task-N-attempt-1.json` 保存展开输入、父模板与差异、两条路径的实际调用、原值、原因、缺项、诊断及判定。`report.md` 为中文摘要。
- 工作区外的构建和数据根属于本机受信存储。只从已知可信安装准备构建。导入件不提供程序、依赖目录或执行参数。需保留本地数据时，请勿将原始记录直接用作可公开传播的脱敏包。当前未提供迁移打包、跨机性能验收或真实基准映射。

```powershell
node --test industrial-lab/test/build.test.mjs industrial-lab/test/pilots.test.mjs industrial-lab/test/replay.test.mjs industrial-lab/test/batch.test.mjs industrial-lab/test/regression.test.mjs industrial-lab/test/m1.test.mjs
```

验收要求六份测试全部通过且无跳过，再用显式构建运行 smoke 四题和 full 十二题。负控涵盖联接与上级解析、版本切换、供料证据、独立预期、报告缺件、定向复跑和取消。所有额外合同检查均不改变对应套件的固定分母。
