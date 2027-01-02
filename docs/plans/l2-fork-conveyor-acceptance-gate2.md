# Fork 普通带共干隔离验收衔接（路径乙）门 2 实施签核决议

> 类别：附件
> 阶段：施行
> 主文档：draft/l2-fork-conveyor-acceptance-plan.md
> 最后更新：2027-01-02
> 维护说明：本文件为项目所有者签核 Fork 普通带共干路径乙隔离离线实施的门 2 决议快照，原则上只读保留。

## 隔离验收授权范围

项目所有者于 Act 2 独立只读盲审 Round 2（`VERDICT: APPROVED`，High 0 / Medium 0 / Low 0）后，正式签核[Fork 普通带共干隔离验收衔接方案（路径乙）](draft/l2-fork-conveyor-acceptance-plan.md)（计划 blob `3de74d6aa97459c36666940776467c3cf565d5dc`）在**永不合入 `main` 的独立隔离联合验收分支**实施并完成离线验证。

1. **基线组装与零增量回归**：以最新本地 `main` 为唯一底座，确定性叠入 `CMP-06-02 @ 8fc915f` 的 8 件 TS 文件与 `OBS-04-02 @ ab47b68` 的 4 件 Java 文件；先跑通全量 TS 测试与 Java 全部 SelfCheck（提交 A），再叠入精确 7 件隔离增量（提交 B）。
2. **隔离分支精确 7 件写集（永不合入 `main`）**：
   - `New`：`mcp-server/src/planning/forkAcceptance.ts`
   - `New`：`mcp-server/test/forkAcceptance.test.mjs`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/PlanningExecutionHandlers.java`
   - `New`：`bridge-mod/src/main/java/mindustrymcp/ForkAcceptanceLedger.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/IndustrialMiningSnapshot.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
   - `New`：`bridge-mod/src/test/java/mindustrymcp/ForkAcceptanceSelfCheck.java`
3. **严格边界**：本次仅授权隔离分支离线实施与本地提交；**不改动派发分片或看板，不提前核销或代签 `CMP-06-02` / `OBS-04-02` / `ACT-04-01`，不解锁桥能力，不授权启动游戏、实机施工或远端推送**。普通带/核心口/并发池批准证据信任根为后续实机施工前的硬前置闸门，缺证严禁施工。
