# Islands 硅冶炼厂供料与搜索补正门 2 实施签核

> 类别：附件
> 阶段：草案
> 主文档：draft/l2-silicon-supply-plan.md
> 说明：实施决议
> 日期：2027-01-01
> 依据：[评审通过稿](draft/l2-silicon-supply-plan.md)，登记提交 `e60f42b85a7c54b801d978302b91594d13068cef`，计划 blob `8dd6395861f5fa01e47ab78761f37928d358b1e1`。

## CMP-32

项目所有者签核 CMP-32-01，按[派发协议](../protocols/tooling-task-card.md)提交本地决议、CMP 清单和必要看板，串行登记领取。独立任务工作树仅允许更新下列三个现有文件，离线验证后在任务分支本地提交。

- `mcp-server/src/planning/industrialSolver.ts`
- `mcp-server/src/planning/industrialEvaluator.ts`
- `mcp-server/test/industrialSolver.test.mjs`

<!-- Gate2: CMP-32-01 8dd6395861f5fa01e47ab78761f37928d358b1e1 b9744b817479e5fa7d877ab9899bc59be25d461993c6bd28663e8f44878f9d18 -->

遵照计划第 3 至 5 节，用 Islands S3 同一冻结、机械干采、原预算 3200 及原有其他限制做修订前后对照。验证路由器实际生成且保留能为第二台机组留煤的替代路线、同次评价的炉沙与机组煤双缺、可通过加节点补救的断网、已证缺煤时减少重复评价及旧四线回归。保留截断、未知和失败证据。不得放宽运力、供电、分带、J 排序或施工条件。

计划第 6 节的游戏部署、实建、连续三窗测产和入库核对另批。未获项目所有者本人实测明确放行，不得合入、核销。无扩写集、推送或发布授权。
