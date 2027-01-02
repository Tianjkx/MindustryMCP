# 任务卡与派发协议（项目补充）

> 类别：协议
> 阶段：现行
> 最后更新：2027-01-02
> 维护说明：通用任务层级、状态机、门 2 锚点校验、排他锁与并发规则由 DevKit 单一维护（`devkit protocols --show task-card`）；本文保留 MindustryMCP 专属 11 域分片、环境变量、门 3 结算顺序与标准化派发提示词模板。

## 一、任务层级与 11 个领域分片

任务层级（`TaskSet → Subset（可选）→ TaskPkg → TaskCard`）、落盘/派生状态机、包级 `DRAFT` 拒领语义与门 2 Git 锚点格式（`<!-- Gate2: <cardId> <approvedPlanBlob> <writeSetDigest> -->`）以 `devkit protocols --show task-card` 为准。真源位于 `docs/plans/dispatch/`，受管看板位于 `docs/plans/README.md` 的 `task-dispatch` 区块，配置声明于 [.devkit.json](../../.devkit.json)。

| `setId` | 领域说明 |
|---|---|
| `GOV` | 工程治理与开发工作流 |
| `LIC` | 许可证与第三方依赖治理 |
| `BRG` | 游戏通信、线程安全与运行时桥接 |
| `KNW` | 内容目录与 TMI 可选知识系统 |
| `OBS` | 游戏状态、工厂与事件观测 |
| `LOG` | 物流拓扑与异常诊断 |
| `PWR` | 独立电网观测与诊断 |
| `CMP` | 确定性计算与合法性预检 |
| `ACT` | 原子操作与执行回执真实性 |
| `CAM` | 战役进度与回档异常调查 |
| `BEN` | 评测、回放与 Benchmark |

命名建议：`pkgId` 使用 `<TaskSet>-<NN>`，`cardId` 使用 `<TaskSet>-<NN>-<NN>`（例如 `KNW-01` / `KNW-01-01`）。

## 二、派发工具命令与旧工作树兼容

`tools/data/task_dispatch.py` 调用 `devkit.dispatch.engine`，保留本项目的参数校验、时区格式与旧锁目录约定，加锁由 DevKit 统一实现。主控在集成工作树根目录执行以下命令。

```powershell
python -B tools/data/task_dispatch.py --selftest
python -B tools/data/task_dispatch.py --check --ready --conflicts
python -B tools/data/task_dispatch.py --write
python -B tools/data/task_dispatch.py --packet <cardId>
python -B tools/data/task_dispatch.py --claim <cardId> --authority <mainWorktree> --proposal <claim.json>
python -B tools/data/task_dispatch.py --done-proposal <cardId>
python -B tools/data/task_dispatch.py --done <cardId> --authority <mainWorktree> --proposal <done.json>
```

项目专属环境变量保持 `MINDUSTRYMCP_DISPATCH_BASE`（可选指定集成基线 SHA）与 `MINDUSTRYMCP_DISPATCH_STATE_HOME`（排他锁文件目录）；继续采用整文件大小写不敏感互斥。

仅允许主控从最新权威集成工作树运行本仓 `python -B tools/data/task_dispatch.py` 执行 `--write`、`--claim` 和 `--done`。禁止跨工作树写入、外部配置覆写及裸 DevKit 写入。合入后重新生成提案，避免沿用过期的基线或分片指纹。

默认先取旧状态锁、再取 DevKit 状态锁，逆序释放。显式设置 `MINDUSTRYMCP_DISPATCH_STATE_HOME` 时所有进程必须统一目录，仅锁同一文件一次。旧版脚本刷新看板不加锁，旧版工具也可能不识别写策略，必须停用旧写者。分片与看板分别原子替换；看板失败时先核实分片状态，运行项目入口 `--write --check` 修复漂移，禁止盲目重放提案。

## 三、隔离 worktree 流水线、门 3 结算与主动回传

- **主控是集成工作树与派发总账的唯一写者**；工作者只修改自己获准的 worktree，禁止改分片/看板或直接 `git push`。
- **发包顺序**：创建独立 Git worktree → 启动空闲 T3 实施线程取得 `threadId`（标题统一用 `任务-<cardId>` 前缀，严禁把模型名/档位写进标题）→ 主控在集成工作树串行执行 `--claim` 并提交 → 将子 worktree 快进至最新基线 → 通过 `t3_thread_send` 下发完整任务包。
- **结算顺序**：新功能及重大修复先按[开发流程](tooling-agent-workflow.md)提交实测清单并获项目所有者本人实测放行（门 3） → 主控独立复核并合入分支 → 跑适用构建/测试与暂存区隐私检查 → 执行 `--done` 核销并提交 → 清理临时 worktree/分支 → 将已结束线程标记 `settled` / `archived`。
- **唯一权威回传地址**：读取本机忽略文件 `.local/dispatch-controller.json` 中的 `environmentId` 与 `threadId` 写入任务提示词。**严禁将私人会话 UUID 写入公开仓库文档或任务卡。**

## 四、原子任务标准化派发提示词模板

```text
请实施 `<CardID>`（<阶段与卡标题>）。

1. 派发与工作树边界
   - 主控已完成门 2 登记与 `--claim`（提交 `<ClaimCommitSHA>`）。
   - 唯一工作树：`<WorktreeAbsPath>`（分支 `<BranchName>`，基线 `<ClaimBaseSHA>`）。禁止改动主集成工作树或执行 `git push`。

2. 严格遵守 ExactWriteSet
   - <逐项列出 New/create 或 Existing/update/delete 路径>
   - 禁止修改派发分片、看板、未授权文件或 `.local/`；遇须扩写集或冲突立即停下并回传主控。

3. 实现、验证与清理
   - 遵循根目录 `AGENTS.md`、简体中文注释与默认拟真红线。
   - 按模块运行真实构建/测试命令并保留退出码；本地按职责分批提交，提交前跑暂存路径、空白与隐私模式检查。
   - 涉及工业布局或建造时，按 docs/protocols/tooling-agent-workflow.md §2.5 列出实际施工、持续运行、核对入库的步骤和预期，回传实机证据或待测缺口。未经授权不得操作游戏。
   - 定向清理本任务独占临时产物，确保最终 `git status --short` 为空。

4. 完成后务必主动回传主控（地址取自本机 `.local/dispatch-controller.json`，勿猜测）
   - 调用 `t3_thread_send(environmentId="...", threadId="...", mode="auto", message="...")`
   - message 须包含：分支名、基线与本地提交 SHA、ExactWriteSet 核对结果、实跑验证命令与真实退出码、未测试局限、临时产物清理确认。
```
