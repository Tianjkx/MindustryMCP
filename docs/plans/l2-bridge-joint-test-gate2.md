# 铜铅桥采样器与校验器联合提测门 2 实施签核

> 类别：附件
> 阶段：草案
> 主文档：draft/l2-bridge-joint-test-plan.md
> 说明：实施决议
> 日期：2027-01-01
> 依据：[联合提测计划](draft/l2-bridge-joint-test-plan.md)，登记提交 `82669716559988e808228184a4f9c8d56e29a6e1`，计划 blob `1f93fed8a7765ac77005f58978c58cf1e340bd43`。

## BEN-08C

项目所有者签核 BEN-08-03 原号重签，取代[原铜铅计划第 2 节](draft/l2-copper-lead-mcp-plan.md)与[五片决议](l2-multi-cluster-mcp-gate2.md)对本卡领取前置的旧安排。领取仅依赖已完成的 OBS-04-01。主控在本地提交决议、BEN 清单和看板，登记领取。独立工作树从领取提交实施，离线验证并在任务分支本地提交。按计划第 1.2 节锁定以下五件。

- 新增 `bridge-mod/src/main/java/mindustrymcp/MiningBridgeSampler.java`
- 新增 `bridge-mod/src/test/java/mindustrymcp/MiningBridgeSamplerSelfCheck.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsHandlers.java`
- 修改 `bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
- 新增 `scripts/sample-mining-bridge.mjs`

<!-- Gate2: BEN-08-03 1f93fed8a7765ac77005f58978c58cf1e340bd43 7d78a0fafe9168215dcf5feff57486f649d72641cecee51b31ae8ed31b4b47cf -->

BEN-08-01 保留原签、原六文件、原分支和 ACTIVE 状态，固定 `b7c530dc09dab1cb9d5595f90a92d298120bc14d` 只读对照。不得把该分支并入采样器。按计划第 2 至 5 节验证真实拓扑、逐支逐帧守恒、饱供、反压、精确边界、失效、内存与分页、跨端复算和适用性拒收。合成验证仅限离线。无法观测或五件不足即停报。后续另批隔离标定，同场取证、独立复算，先由本人单独放行 01 并复验合入核销，再用最新主线复核 03，由本人另行放行。下游依赖及其他门禁不变。

本次不授权游戏、部署、施工、现场采样、批准运量、合入、核销、推送或发布。
