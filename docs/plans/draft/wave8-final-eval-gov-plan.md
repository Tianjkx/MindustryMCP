# Wave 8 收官实施草案 v2（`Groups.build` 隐患修复 + `BEN-02-02..04` + `GOV-01-03`）

> 类别：计划
> 阶段：草案（v2，已闭环 Act 2 Round 1 全部 2 High + 4 Medium + 1 Low 意见）
> 最后更新：2026-12-28
> 目标：清零已知 `Groups.build` 休眠漏计隐患，按 DAG 依赖顺序交付 Level 1–5 评测任务集、基线与跨会话盲测对照工具、长期规划文档，并完成最终**可复现构建说明与全量可达历史隐私/依赖终审**（`GOV-01-03`）。
> 诚实边界声明：**本波交付可运行的隔离夹具、任务定义、规划文档与全量审计报告；严禁在无真实 LLM API 或未跑完长时对局时伪造任何“盲测通过”或“战役毕业”分数。** 严禁建公开仓、配 remote、`git push` 或对外发布 Release。

---

## 一、严格按 DAG 依赖分阶段推进

- **阶段 1（无依赖冲突，可并行领取）**：`BRG-FIX-GROUPS`（主控简洁修复）+ `BEN-02-02`
- **阶段 2（待 `BEN-02-02` 核销 `DONE` 后领取）**：`BEN-02-03`
- **阶段 3（待 `BEN-02-03` 核销 `DONE` 后领取）**：`BEN-02-04`
- **阶段 4（终审卡，待阶段 1–3 全部收官后执行）**：`GOV-01-03`

---

## 二、阶段 1：`BRG-FIX-GROUPS` 与 `BEN-02-02`

### 1. `BRG-FIX-GROUPS`（简洁开发流程：修复两处已知 `Groups.build` 隐患）
- **ExactWriteSet**：
  - `Existing`: `bridge-mod/src/main/java/mindustrymcp/FactoryStatusReader.java`
  - `Existing`: `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- **最小修复**（对齐 `SpatialHandlers.java:272` 模式）：
  - 在 `FactoryStatusReader.readFactories()`（L37）和 `ProductionStatsTracker.capture()`（L149）中，判空 `Vars.state == null || Vars.state.teams == null` 后遍历 `Team.all` 的 `TeamData.buildings`（用 `IntSet` 按 `building.id` 去重）。
  - **保持全阵营原有语义**（不新增 `core.team` 过滤；`FactoryStatusReader` 既有按 `(tileY, tileX, block.name)` 排序不变，`ProductionStatsTracker` 既有 `TreeMap` 汇总不变）。
- **验证**：`gradle -p bridge-mod check jar` + 同步隔离服务端 JAR + 复跑 `MINDUSTRY_GAME_PORT=16567 node scripts/smoke-test.mjs`。

### 2. `BEN-02-02`：隔离基线存档与 Level 1–3 工业评测任务集
- **ExactWriteSet**：
  - `New`: `evaluation/tasks/level1-3-industrial.json`
  - `New`: `scripts/run-eval-suite.mjs`
  - `New`: `agent-runner/tests/evalSuite.test.mjs`
- **核心契约**：
  - 定义 `schemaVersion: 1` 的 **Level 1–3 工业评测任务集**（每题含 `taskId`、`level`、`sector`/`map`、`toolProfile`、`memoryMode`、`goal`、`maxSteps`、`objectiveChecks[]`、`requiresGodMode: false`、`expectedArtifacts[]`）：
    - **Level 1**（基础采矿与运输）：铜/铅采矿落格、传送带连通入核、零 `DRILL_NO_OUTPUT`/`BELT_HEAD_ON`；
    - **Level 2**（初级工业化）：煤炭→石墨压机与定量配比（对齐 `capacityPlanner`）、独立电网正净功率；
    - **Level 3**（多原料与诊断排障）：硅/玻璃基础产线与物流诊断修复闭环。
  - `scripts/run-eval-suite.mjs`：支持 `--suite <path>`、`--mode dry-run|prepare-baselines`、`--profile atomic|computed|macro`、`--output <dir>`；`dry-run` 严格校验 Schema、拒绝 `requiresGodMode=true` 和混轨参数；`prepare-baselines` 在隔离端口 `16568`（`godMode=false`）创建只读隔离基线元数据清单（不碰 Steam 或玩家存档）。
  - 单测：覆盖 Schema 校验、拒绝作弊标记、`dry-run` 计划输出与非法参数拒止（使用 `os.tmpdir()`）。

---

## 三、阶段 2：`BEN-02-03`（待 `BEN-02-02` `DONE` 后领取）

### `BEN-02-03`：Level 4 塔防评测与冰冻森林跨会话盲测对照框架
- **ExactWriteSet**：
  - `New`: `evaluation/tasks/level4-defense-and-blind.json`
  - `New`: `scripts/compare-eval-runs.mjs`
  - `New`: `agent-runner/tests/compareEvalRuns.test.mjs`
- **核心契约**：
  - **`level4-defense-and-blind.json`**：定义 Level 4 塔防评测（防线漏斗、弹药供给、`predict_defense_wave` 覆盖检查、`EMERGENCY_MODE` 抢占）与冰冻森林跨会话盲测对照实验规格（`none` vs `learning` 两组对照）；顶层元数据明确记录 `executionStatus: "NOT_RUN_REQUIRES_LIVE_LLM"`（**绝不伪造成 `RunMetricRecord` 写入 `runs.jsonl`**）。
  - **`scripts/compare-eval-runs.mjs`**：
    - 仅接受 **JSON 输入**：`--baseline <json|jsonl>` 与 `--candidate <json|jsonl>`（明确接受 `evaluation/runs.jsonl` 或 `eval-report.mjs --format json` 生成的 JSON 报告，**拒绝 Markdown 文件**）；
    - 强制校验两组对照 **`toolProfile` 一致、`model` 一致、`sector` 一致，且零 `godModeTainted=true`**（任一失配立即非零退出！）；
    - 输出各维度差值 JSON/Markdown（含顶层 `executionStatus` 字段支持 `NOT_RUN_REQUIRES_LIVE_LLM`，缺项留 `null`，严禁伪造显著性结论）。
  - 单测：覆盖 JSON 报告/JSONL 输入、拒绝 Markdown、`toolProfile`/`model`/`sector` 失配拦截、`godModeTainted=true` 拒收、差值计算与缺项 `null` 保留。

---

## 四、阶段 3：`BEN-02-04`（待 `BEN-02-03` `DONE` 后领取）

### `BEN-02-04`：科技树长期规划器、跨区运输原语与 Level 5 验收规划文档
- **ExactWriteSet**：
  - `New`: `docs/plans/phase4-strategic-planner-spec.md`
  - `New`: `evaluation/tasks/level5-strategic-checklist.json`
- **核心契约**：
  - 基于现有 `get_tech_tree`、`list_sectors`、`play_sector` 与 `server-release.jar` 真实边界，规划 Phase 4 战略层接口草案（科技依赖排序器、发射台/跨区运输 MCP 原语需求、后方基地维护规则）与 Level 5 战役毕业验收清单 JSON；明确区分“已具备原语”与“未来待实现原语”，绝不把规划写成已实现。

---

## 五、阶段 4（终审）：`GOV-01-03`

### `GOV-01-03`：可复现构建说明与开源前最终隐私/全量可达历史审计
- **ExactWriteSet**：
  - `New`: `docs/guides/reproducible-build.md`
  - `New`: `docs/audits/pre-release-audit.md`
- **可复现的全量可达历史审计步骤**（范围：仓库全部 refs 可达提交，不漏历史 blob！）：
  1. **路径审计**：用 `git rev-list --all` 枚举全部可达提交，再对每个提交执行 `git ls-tree -r --full-tree <commit>` 收集去重后的 `(path, blobSha)` 集合；检查禁止路径正则：`(^|/)\.local/`、`(^|/)runtime/`、`(^|/)schematics-library/`、`\.msav$`、`(^|/)\.env($|\.(?!example$|sample$))`（正反例：`.env` 与 `.env.local` **命中**，`.env.example` 与 `.env.sample` **不命中**）、`(^|/)node_modules/`、`(^|/)dist/`。
  2. **内容隐私与凭据扫描（可复现规则 + 正反例自检）**：通过 `git cat-file --batch` 逐一读取上述全部去重后的可达文本 blob（跳过含 `\x00` 的二进制对象），运行带边界和长度条件的模式：
     - OpenAI 类密钥：`(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}`（正反例断言：`task-dispatch` **不命中**，合成 `sk-test1234567890abcdefghij` **命中**）；
     - GitHub/Google Token：`ghp_[A-Za-z0-9]{20,}`、`AIza[A-Za-z0-9_-]{25,}`；
     - 本机用户路径与本地链接：`[A-Za-z]:\\Users\\`、`file:///`;
     - 常见私人邮箱：`[A-Za-z0-9._%+-]+@(qq|gmail|163|126|outlook|hotmail)\.com`；
     - 明确区分“指定模式零命中”与“人工审阅确认”。
  3. **许可证与第三方合规复核**：`GPL-3.0-only` 与 `THIRD_PARTY_NOTICES.md` 一致性，确认零 `LicenseRef-MITNC-1.0` / `CC-BY-NC-SA-4.0` / `MaxRateCalculator` 源码混入。
  4. **终态构建与自测复核**：记录 `gradle -p bridge-mod check jar`、`mcp-server`、`agent-runner`、`doc_sync_common.py --selftest`、`gen_agent_model_policy.py --selftest --check`、`task_dispatch.py --selftest --check --ready --conflicts` 的真实退出码。
  5. **显式红线**：本审计报告仅记录事实与阻塞项，**严禁擅自创建公开仓、配置 remote 或 `git push`**；对外开源前仍须项目所有者最终亲决。
