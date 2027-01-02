# 铜铅桥采样供料判据（`bridge-opportunity-v1`）门 2 补充签核决议

> 类别：附件
> 阶段：施行
> 主文档：draft/l2-bridge-opportunity-criterion-plan.md
> 最后更新：2027-01-02
> 维护说明：本文件为项目所有者在基线 `48266cd` 上签核 `BEN-08-03` 采纳 `bridge-opportunity-v1` 判据的门 2 补充决议快照，原则上只读保留。
> 原签追溯：[原门 2 实施签核](l2-bridge-joint-test-gate2.md) · [纯格式修订等价补签](../audits/doc-header-remediation-gate2.md#ben-08c)

## BEN-08C 补充决议

项目所有者于 Act 2 独立只读盲审 Round 3（`VERDICT: APPROVED`，High 0 / Medium 0 / Low 0）后，正式签核[铜铅桥采样的供给判据、帧内证据与专仓可行性（bridge-opportunity-v1）](draft/l2-bridge-opportunity-criterion-plan.md)作为 `BEN-08-03` 的门 2 补充实施依据。

1. **原签历史与写集不变**：`BEN-08-03` 继续保持 `ACTIVE` 状态、原领卡提交 `052c839`、原分支 `t3/ben-08-03-bridge-sampler` 与原五件 `ExactWriteSet`（不扩写集，不改动固定于 `b7c530d` 的 `BEN-08-01` 六文件）：
   - `New`：`bridge-mod/src/main/java/mindustrymcp/MiningBridgeSampler.java`
   - `New`：`bridge-mod/src/test/java/mindustrymcp/MiningBridgeSamplerSelfCheck.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/ProductionStatsHandlers.java`
   - `Existing`：`bridge-mod/src/main/java/mindustrymcp/ProductionStatsTracker.java`
   - `New`：`scripts/sample-mining-bridge.mjs`
2. **新判据版本与严格红线**：采用正式判据版本 `bridge-opportunity-v1`（独立满供参照状态机 + `T` 后目标饱和反事实 + 原生合法联合轨迹竞争 + 逐钻安全侧仓容包围 + Arc 主线程只读原始位复算）；严禁暗改固定 `BEN-08-01` `v2` 合同或把未知折算为 `true`，若五件或原 `v2` 合同无法表达须立即停报。
3. **授权边界**：本次仅授权在原独立工作树实施、完成全部离线正反例与跨端复算对照并在任务分支本地提交；**不授权启动游戏、现场采样、批准任何桥运力 `K`、解除工业禁桥、合入 `main`、核销或推送**。

<!-- Gate2: BEN-08-03 23555e48a457e937f973aa9c06dd11107482e728 7d78a0fafe9168215dcf5feff57486f649d72641cecee51b31ae8ed31b4b47cf -->
