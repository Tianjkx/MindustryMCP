# MCP 多目标生产需求联算门 2 实施签核

> 类别：附件
> 阶段：AQ-65 A、BQ-101 A，门 1 已签核，独立只读评审第一轮 REVISE，已修订待复核
> 主文档：draft/mcp-shared-production-demand.md
> 说明：实施决议
> 日期：2027-01-01
> 依据：[多目标生产需求联算计划](draft/mcp-shared-production-demand.md)，计划 Git blob `53a315f9447479c0027ce56c117688d6e34d0a42`，核对基线 `432d2f9cd171c206669d1edc840892b67bfaee06`。

## 实施决议

第一轮独立只读评审要求修订，计划第 5 节记录 H1、M1、L1、L2 四项处理结果。同一评审方第二轮结论为 APPROVED，四项全部闭合。保留送审稿原文及其阶段标注。本决议记录后续签核。

项目所有者已授权主控本地提交原版计划、本决议、CMP 分片和生成看板，登记并领取一张卡，派发独立工作树实施、验证和分支本地提交。复用已有依赖，禁止安装、扩大写集、推送及操作游戏。项目所有者本人亲测并明确放行前不得合入主线或核销。

## CMP-08

### CMP-08-01 MCP 多目标生产需求联算

按计划第 2～4 节扩展已有 `compute_production_demand` 的可选参数，复用内部多目标计算。保留单目标调用、工具集合及权限。仅计算显式需求与预留，不能据此判定地图可建或实际产线达标。

- Existing/update `mcp-server/src/index.ts`
- New/create `mcp-server/test/productionDemandMcp.test.mjs`
- Existing/update `docs/reference/mcp-tools.md`

验收遵循计划第 4 节 T1～T6 及全部命令。通过真实 stdio 核对调用、错误恢复、目标归属与限额，完成 Server 全测和 Runner 权限回归。提测时交付可重放输入及本人验证步骤。

<!-- Gate2: CMP-08-01 53a315f9447479c0027ce56c117688d6e34d0a42 a8a5dee69a16e1c820645f6d7791a48a39a9e9cbd26094db2d0d0051956033c6 -->
