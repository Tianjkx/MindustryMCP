# 任务卡与派发协议

> 类别：协议
> 阶段：现行
> 最后更新：2026-12-31
> 维护说明：TaskSet 分片规则、状态机、门 2 锚点、隔离 worktree 流水线或主动回传模板变化时同步更新。

## 一、任务层级与 11 个领域分片

层级固定为：`TaskSet → Subset（可选）→ TaskPkg → TaskCard`。真源位于 `docs/plans/dispatch/`，看板视图位于 `docs/plans/README.md` 的受管区块 `task-dispatch`。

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

## 二、状态机与门 2 校验

- **落盘状态**：`OPEN`（待领取）、`ACTIVE`（已领取）、`DONE`（已完成）。
- **派生状态**（`OPEN` 卡按严格顺序判定）：
  1. 有 `blocker` → `BLOCKED_BY_WRI`
  2. 未通过有效门 2 校验 → `WAITING_GATE2`
  3. 任意前置 `dependsOn` 非 `DONE` → `BLOCKED_DEP`
  4. 与任意 `ACTIVE` 卡存在路径冲突（Unicode NFC + 大小写不敏感整文件互斥） → `BLOCKED_BY_WRI`
  5. 全部通过 → `READY`
- **包级 `DRAFT` 语义**：`gateStatus == "DRAFT"` 时，`gate2` 必须为 `null`，下属卡片必须为 `OPEN`，派生状态固定为 `WAITING_GATE2`；`--packet` / `--claim` 必须非零拒绝。
- **门 2 机器记录**：审批引用的 `decisionRef` 格式为 `<完整40位提交SHA>:<仓库相对路径>#<锚点>`，对应提交文件内必须存在：
  ```markdown
  <!-- Gate2: <cardId> <approvedPlanBlob> <writeSetDigest> -->
  ```
  其中 `writeSetDigest` 为规范化 `exactWriteSet`（按 `ref`/`mode`/`result` 排序，UTF-8 紧凑 JSON）的 SHA-256；`approvedPlanBlob` 须等于当前基线 `planDoc` 的 Git blob SHA。
- **引导期说明**：仓库首次基线提交（Phase 0 Batch 0）完成前无 `HEAD`，`task_dispatch.py` 仅允许 `--selftest`；自 Phase 1 起全部任务卡恢复标准 Git 锚点校验。

## 三、派发工具常用命令

```powershell
python -B tools/data/task_dispatch.py --selftest
python -B tools/data/task_dispatch.py --check --ready --conflicts
python -B tools/data/task_dispatch.py --write
python -B tools/data/task_dispatch.py --packet <cardId>
python -B tools/data/task_dispatch.py --claim <cardId> --authority <mainWorktree> --proposal <claim.json>
python -B tools/data/task_dispatch.py --done-proposal <cardId>
python -B tools/data/task_dispatch.py --done <cardId> --authority <mainWorktree> --proposal <done.json>
```

工具默认使用环境变量 `MINDUSTRYMCP_DISPATCH_BASE`（可选指定集成基线 SHA）与 `MINDUSTRYMCP_DISPATCH_STATE_HOME`（排他锁文件目录）；第一版仅采用整文件互斥，后续确有高并发热点需求时再扩展精细并发原语。

## 四、隔离 worktree 流水线与主动回传

- **主控是集成工作树与派发总账的唯一写者**；工作者只修改自己获准的 worktree，禁止改分片/看板或直接 `git push`。
- **发包顺序**：创建独立 Git worktree → 启动空闲 T3 实施线程取得 `threadId`（标题统一用 `任务-<cardId>` 前缀，严禁把模型名/档位写进标题）→ 主控在集成工作树串行执行 `--claim` 并提交 → 将子 worktree 快进至最新基线 → 通过 `t3_thread_send` 下发完整任务包。
- **结算顺序**：新功能及重大修复先按[开发流程](tooling-agent-workflow.md)提交实测清单并获项目所有者本人实测放行 → 主控独立复核并合入分支 → 跑适用构建/测试与暂存区隐私检查 → 执行 `--done` 核销并提交 → 清理临时 worktree/分支 → 将已结束线程标记 `settled` / `archived`。
- **唯一权威回传地址**：读取本机忽略文件 `.local/dispatch-controller.json` 中的 `environmentId` 与 `threadId` 写入任务提示词。**严禁将私人会话 UUID 写入公开仓库文档或任务卡。**

## 五、原子任务标准化派发提示词模板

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
