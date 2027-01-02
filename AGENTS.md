# MindustryMCP 项目协作与工程契约 (AGENTS.md)

> 类别：协议
> 阶段：现行
> 最后更新：2027-01-02
> 维护说明：通用开发流程、任务派发与模型管理由 DevKit 单一维护（见 `.devkit.json`）；本文保留 MindustryMCP 专属工程红线、门 3 实机验收、许可与公私隔离边界、构建入口及双 AGENTS 分工（游戏内自主学习 Agent 规范仍以 [MindustryAgent/AGENTS.md](MindustryAgent/AGENTS.md) 为准）。

## 1. 通用治理基座与双 AGENTS 分工

- **统一依赖 DevKit**：本仓库的开发流程体系、任务派发引擎与模型号池解析统一由 **DevKit `v0.5.1`**（固定提交 `d79d37e426ad8983db4dc00116f106340f38f7f0`，已包含受控适配器 `run_adapter_args` / `adapter_state_lock`、`change`/`*` 钩子修复与全仓隐私基线能力，配置见 [.devkit.json](.devkit.json)）维护；通用协议全文可通过 `devkit protocols --list` / `devkit protocols --show <name>` 查阅，标准化执行指南见 `devkit skills list`。仓内 `tools/data/` 保留兼容薄入口以保障既有脚本命令零断裂。
- **开发与游玩两套 AGENTS 严格分离**：
  - **根目录 `AGENTS.md`（本文）**：约束人类与开发期 AI Agent 如何协作**开发 MindustryMCP 项目本身**。
  - **[MindustryAgent/AGENTS.md](MindustryAgent/AGENTS.md)**：约束**游戏内自主游玩 Agent** 在 Mindustry 中的感知、建造、验收与反思规范。两者职责严格分离，禁止混用。
- **只读与写权边界**：只读提问、盘点与审查不自动授予写文件权限；代码实施、提交、远端建仓、推送与正式发布均须以明确签核为界。
- **模式路由优先级**：**计划模式（Plan）**（只读推演，严禁改仓）> **目标模式（Goal）**（签核边界内连续推进，非重大项采用推荐项）> **普通模式（Normal）**（按标准开发流程确认后执行）。
- **双轨表达口径**：仓内契约文档保持严谨、无歧义的工程规范表述；面向项目所有者的日常会话交流采用通俗直白的自然语言配合标准工程术语（如 Git 提交、Schema、Worktree、GPL-3.0、MCP）。

## 2. 标准开发流程、简洁开发流程与门 3 实机放行

通用 SDD 主流程、AQ/BQ 分层纪律、Act 2（≤5 轮同线程复用）、Act 3（≤2 轮有限修复）及简洁开发流程以 `devkit protocols --show agent-workflow` 为准；本项目在此基础上叠加 **【门 3：项目所有者实测放行】** 与工业布局实机验收硬要求（详见 [docs/protocols/tooling-agent-workflow.md](docs/protocols/tooling-agent-workflow.md)）：

```text
Act 1（AQ 守 SRS 需求边界 → BQ 锁 SDS 设计与写集 → 目标草案）
  ─▶ 【门 1：草案审议签核】 ─▶ Act 2（独立只读/跨模型评审 ≤5 Round，APPROVED 即止）
  ─▶ 【门 2：实施签核（锁定 ExactWriteSet）】 ─▶ Act 3（核对工作树与写集 → 分阶段实施与局部验证 → 全量 diff 审查 → ≤2 轮有限修复 → 终态验证与清理独占临时产物 → 分支本地提交与提测清单）
  ─▶ 【门 3：项目所有者实测放行】 ─▶ 主控合入 main、核销 DONE、定向清理 worktree/已合入分支并 settle
```

- **六类高危红线（严禁代签，必须人类亲决）**：
  1. 核心数据模型、存档格式或公共协议重大变更；
  2. 扩大 `ExactWriteSet`；
  3. 未授权提交、建仓、推送、强推重写历史及对外正式发布；
  4. 删除或覆盖用户真实数据或存档；
  5. 废弃或放宽测试门禁；
  6. 改变项目许可证（现行 `GPL-3.0-only`）或引入存在材料性授权风险的第三方代码。
- **合入前实测门禁（项目所有者硬性要求）**：所有**新功能及重大修复**的自动化构建、单测与隔离脚本通过仅作为**提测前提**；实施完成后代码必须先停留在独立任务分支 / worktree 并提供可执行的实测清单，**经项目所有者本人实测通过并明确放行后**，方可由主控合入 `main` 并核销 `DONE`（严禁代签，不得以 CLI 检查替代游戏实机验收）。
- **工业布局与建造实测**：涉及工业布局或建造的功能与修复，门 3 必须按[实机验收清单](docs/protocols/tooling-agent-workflow.md#25-工业布局与建造实机验收)完成**实际施工、持续运行、核对入库**。模拟结果、摆放预检和施工入队均不能替代实机验收。

## 3. 项目核心工程红线

- **原子化 MCP 与 Runner 权限边界**：默认提供准确知识、真实状态、确定性计算与合法操作执行；不得把「一键通关/自动决策全基地」混入基础原子工具模式。评测与调用必须区分 `atomic` / `computed` / `macro` 模式，严格遵守 `agent-runner` 权限边界。
- **默认拟真、禁作弊与环境隔离**：默认 `godMode=false`；禁止强制跳过波次、篡改波次计数伪造通关、注入资源或将 `QUEUED` 伪报为 `COMPLETED`。测试与开荒一律使用隔离 `runtime/`，严禁未经明确另批触碰用户 Steam 客户端或 Steam 存档（仅在获项目所有者显式另批的 Steam 实机例外场景按指定边界执行）。
- **运行栈、线程安全与本地回环鉴权**：
  - 本地实质 PowerShell 命令与脚本统一使用 MSI PowerShell 7（`%ProgramFiles%\PowerShell\7\pwsh.exe`），禁止回退 Windows PowerShell 5.1；
  - `bridge-mod/` 使用 Java 17 + Gradle；所有世界读写须经 `BridgeDispatcher` 调度回 Arc 主线程；
  - `BridgeServer` 默认仅绑定 `127.0.0.1` 并做常量时间 Token 校验，禁止暴露无鉴权远程接口。
- **复用优先与 GPL 洁净室合规**：优先级为「项目既有实现 → Mindustry 原生 API → 兼容许可证第三方模块 → 适配器 → 借鉴算法 → 独立实现」。严格执行 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 的洁净室红线（严禁向 `GPL-3.0-only` 主仓复制 `LicenseRef-MITNC-1.0`、`CC BY-NC-SA` 或权属不明代码）。
- **简体中文注释与诚实留痕**：新增/修改代码注释默认使用简体中文（标识符保留英文原文）；遵守行为准则（通用九条见 `devkit protocols --show agent-conduct`，项目对照见 [docs/protocols/tooling-agent-conduct.md](docs/protocols/tooling-agent-conduct.md)）。

## 4. 公私隔离、模型策略与任务派发

- **开源公私隔离**：公开仓库仅保存通用 Schema、脱敏示例（[schemas/docs/agent-model-policy.example.json](schemas/docs/agent-model-policy.example.json)）与工具薄入口。私人号池与通告保存在本机 DevKit 共享目录，主控回传配置保存在被忽略的 `.local/dispatch-controller.json`，均禁止提交进 Git。无私人配置时，公开示例副本必须可直接通过校验。
- **模型策略统一解析**：开发代理统一使用本机 DevKit V2 共享策略。派发前运行 `devkit model-policy --show-source`，仅接受 `global-shared`，再执行 `devkit model-policy --check`。按规划、实施、评审、调研、验收及简单、复杂、攻坚三级选择任务，通过 `devkit model-policy --resolve <任务> <难度> <权限>` 获取目标。权限以实际授权为上限。来源不符、策略缺失或校验失败时停止派发，禁止使用仓内示例、降档或跨池。 兼容入口 `python -B tools/data/gen_agent_model_policy.py --check` 仅校验仓内脱敏示例。
- **子代理、独立会话与 11 域任务派发**：遵循 [docs/standards/tooling-subagent-usage.md](docs/standards/tooling-subagent-usage.md)——**评审、Act 2 复核与只读调研使用 `delegate_task` 子代理**（同 `childThreadId` 复核/追问须用 `t3_thread_send` 续聊）；**代码与文档实施任务一律使用 `t3_thread_launch` 创建独立顶层会话**（配独立 worktree，方便项目所有者随时查看、接手与干预）。派发口径遵循 [docs/protocols/tooling-task-card.md](docs/protocols/tooling-task-card.md)（11 域分片、整文件互斥、门 2 Git 锚点、主控唯一写账）。仅允许主控从最新权威集成工作树通过 `python -B tools/data/task_dispatch.py` 串行刷新看板、领取和核销。保持 `adapter_only` 与 `adapterEngine: builtin`，禁止通过旧脚本或裸 DevKit 命令写账。

## 5. 常用本地构建与门禁命令

- **Java Bridge 插件（`bridge-mod/`）**：Java 17 + Gradle（`compileOnly` 官方 `runtime/jars/server-release.jar`）；部署脚本 `scripts/deploy-mod.ps1`。
- **TypeScript MCP Server（`mcp-server/`）**：`cd mcp-server && npm run typecheck && npm run build`。
- **TypeScript Agent Runner（`agent-runner/`）**：`cd agent-runner && npm run build && npm test`。
- **烟雾测试**：`node scripts/smoke-test.mjs`（需本地已就绪隔离 `runtime/`）。
- **治理与文档门禁（兼容薄入口 + DevKit 统一门禁）**：
  - `python -B tools/data/doc_sync_common.py --selftest`
  - `python -B tools/data/gen_agent_model_policy.py --selftest --check`
  - `python -B tools/data/task_dispatch.py --selftest`
  - `python -B tools/data/task_dispatch.py --check --ready --conflicts`
  - `devkit doctor` / `devkit check-privacy --staged`
  - 每批提交前：`git diff --cached --name-only`、`git diff --cached --check` 与暂存区 blob 隐私/禁止路径扫描。

## 6. Git 提交与远端发布边界

- 提交格式见 [docs/protocols/tooling-git-commit-convention.md](docs/protocols/tooling-git-commit-convention.md)（通用规则见 `devkit protocols --show git-commit-convention`）。
- 未经项目所有者明确确认远端仓库地址、公开/私有状态、LICENSE、最终隐私与第三方依赖审计，**严禁创建公开仓库、更改可见性、配置或改写 remote、执行 `git push` 或发布 Release**。
- 实施收尾固定流程：新功能及重大修复的实施会话完成验证后，必须先将**全部 diff 本地提交到任务分支 / worktree** 并交付可执行实测清单（**未获项目所有者实测放行前严禁合入 `main` 或核销 `DONE`**）；待项目所有者实测通过并由主控合入 `main` 核销后，再**定向清理其独占临时产物/worktree 与已合入的 `t3/*` 临时分支**（严禁触碰共享 `runtime/`、`.local/`、`schematics-library/` 或并行任务改动），最后调用 **`t3_thread_organize(action="settle")`** 收尾。
