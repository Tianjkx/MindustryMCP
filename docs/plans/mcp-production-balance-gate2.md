# MCP 满载配平门 2 实施签核

> 类别：附件
> 阶段：AQ-66 A、BQ-102 A 已获门 1 签核，首轮独立只读评审 REVISE，修订后待增量复核。按所有者后续决定，日常以满载配平为主，资源紧张才考虑按目标供料。
> 主文档：draft/mcp-production-balance.md
> 说明：实施决议
> 日期：2027-01-01
> 依据：[满载配平计划](draft/mcp-production-balance.md)，计划 Git blob `3bac8bd2ad8ecba68525485247853ca5a49b1818`，核对基线 `142dd015fb6f27fe3821a3aa2a62249d55f5a86d`。

## 实施决议

首轮独立只读评审要求修订。计划第 6 节记录了大数取整、公开配方投影、冲突与截断分测三项修订。同一评审方第二轮结论为 APPROVED，M1、M2、L1 均已关闭。保留送审稿原文及阶段标注。本决议记录后续签核。

项目所有者授权主控在本地提交已审计划、本决议、CMP 分片和生成看板，登记、领取并派发独立工作树。实施会话按计划第 4 节限定的四个文件实现、验证并在任务分支本地提交。复用现有依赖，禁止安装、扩大写集、推送、启动游戏或改动日常 MCP 配置。项目所有者本人亲测并明确放行前不得合入主线或核销。

## CMP-08B

### CMP-08-02 MCP 满载配平与目标用量对照

依赖已完成的 CMP-08-01。按计划第 2～3 节扩展 `compute_production_demand` 的可选布尔参数 `balance`，兼容旧调用。优先按整数设备满载配置，资源紧张时提供按目标用量计算的对照，保留显式燃料预留和电热峰值。结果限于配方推算，无法据此判定实际运输、供电和游戏产量。

- Existing/update `mcp-server/src/cmp/productionDemand.ts`
- Existing/update `mcp-server/src/index.ts`
- Existing/update `mcp-server/test/productionDemandMcp.test.mjs`
- Existing/update `docs/reference/mcp-tools.md`

完整执行计划第 5 节全部试题、命令、权限回归与真实 stdio 核对。提供隔离 MCP 亲测入口，按 P2、P3、P4 检查满载优先、紧缺对照、多层共用原料和煤源产率变化时的台数切换。

<!-- Gate2: CMP-08-02 3bac8bd2ad8ecba68525485247853ca5a49b1818 d7cea75d796d7d148ff2c9c247b6b8eba8e1d326983a056041a6997e1c572f20 -->
