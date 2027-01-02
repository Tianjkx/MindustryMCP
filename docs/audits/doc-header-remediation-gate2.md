# 历史文档纯格式修订新旧版本对照与门 2 等价补签记录

> 类别：索引
> 阶段：现行
> 最后更新：2027-01-02
> 维护说明：本文件记录基线 `0a7ad6e` 上 82 份历史文档纯格式修订后的新旧 Git blob 对照与 49 张既有任务卡的门 2 等价补签锚点，属只读审计快照。

## 一、签核授权与等价性声明

- **签核范围**：项目所有者在本地 `main` 基线 `0a7ad6eccc98d90ef4982148c5da0f7bccf8dc00` 上签核本次 92 文件纯格式修订与等价版本补签（82 份历史文档格式修正 + 本补签对照记录 1 份 + 9 份受影响派发清单版本引用更新）。
- **纯格式修订提交**：`84531bd9fed146db30cec02831e1b3527c8d72ce`（仅修改 82 份文档的头部元信息区；经逐字节核对，全部 82 份文档的一级标题、正文内容及 106 行既有 `<!-- Gate2: ... -->` 注释与 `0a7ad6e` 完全一致，0 语义改动）。
- **门 2 等价性**：下述 20 份已签核计划文档因头部元信息规范化导致 Git blob SHA 变更；经项目所有者授权等价补签，原决议内容、依赖关系、任务状态与每张卡的 `ExactWriteSet` 及 `writeSetDigest` **全部保持原样不变**，原 `decisionRef` 完整保留于下表以供审计追溯。
- **远端边界**：本次签核仅限本地提交与合入，未授权 `git push` 或对外发布。

## 二、20 份已签核计划文档新旧版本对照表

| 序号 | 计划文档 | 原 blob (`0a7ad6e`) | 新 blob (`84531bd`) | 关联任务包 |
|---:|---|---|---|---|
| 1 | [docs/plans/draft/brg-02-01-planning-bridge-plan.md](../../docs/plans/draft/brg-02-01-planning-bridge-plan.md) | `cfaa74798e0ef334c2e49542c03da55ef4446026` | `2186601cb74bc0b9de66ee5e8c10bc7954b023a0` | `BRG-02` |
| 2 | [docs/plans/draft/cmp-04-01-planning-contracts-plan.md](../../docs/plans/draft/cmp-04-01-planning-contracts-plan.md) | `39eae8dd7eab3d3d3c8a0603947df7f15ed79883` | `3821e7276cbf074555844ff68fd5dcec8ec59e53` | `CMP-04` |
| 3 | [docs/plans/draft/cmp-04-02-production-network-plan.md](../../docs/plans/draft/cmp-04-02-production-network-plan.md) | `5878d095f7db5caac49761a0bc87775fa8930e26` | `2af42d02c80eea6030e4aba19c8b9bbf5b3a22bd` | `CMP-04B` |
| 4 | [docs/plans/draft/cmp-04-03-spatial-candidates-plan.md](../../docs/plans/draft/cmp-04-03-spatial-candidates-plan.md) | `e365c260a1687723c04c98215216ddcd9c455665` | `a1e17adf457939de46d473668a3b2947e393d294` | `CMP-04C` |
| 5 | [docs/plans/draft/cmp-04-04-solver-cli-plan.md](../../docs/plans/draft/cmp-04-04-solver-cli-plan.md) | `61cc50ecb9928a8aa1310f872838a09a356bdd68` | `19a970ca3d0116446159058ac3658708d004fcf8` | `CMP-04D` |
| 6 | [docs/plans/draft/industrial-lab-joint.md](../../docs/plans/draft/industrial-lab-joint.md) | `781dc01274ae499a2125400f27d412fe299b8cc4` | `dbc9bcaab09465dd232db9faec4c8764c3075859` | `BEN-25` |
| 7 | [docs/plans/draft/industrial-lab-visual-analysis.md](../../docs/plans/draft/industrial-lab-visual-analysis.md) | `56ffc13c3692399b88fa8667f96cd9acb3102660` | `29700dd6fe3335fb469e7e1fd5dbcb55c36f7791` | `BEN-26` |
| 8 | [docs/plans/draft/knw-03-01-tmi-fidelity-plan.md](../../docs/plans/draft/knw-03-01-tmi-fidelity-plan.md) | `20a97b79811037e85f334f4a0647eb6991caa59c` | `37912edd9ad152ef00f38bdca65cb121828306f9` | `KNW-03` |
| 9 | [docs/plans/draft/l2-bridge-joint-test-plan.md](../../docs/plans/draft/l2-bridge-joint-test-plan.md) | `1f93fed8a7765ac77005f58978c58cf1e340bd43` | `8e3c131d4869741756caedf1403142d1d969dbdc` | `BEN-08C` |
| 10 | [docs/plans/draft/l2-copper-lead-mcp-plan.md](../../docs/plans/draft/l2-copper-lead-mcp-plan.md) | `bf71a4f0fab7da102d2d643e6aad3e1e5235528b` | `52084ba2c0b20c09279baade337efd1db6b55c01` | `BRG-06`、`OBS-04`、`BEN-08` |
| 11 | [docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md) | `4dda2dbd1e30e76b723f3002343738e6ffed5332` | `1439d8b39cb68573e04504ce2f95238de01bc13e` | `BRG-04`、`OBS-02`、`PWR-02`、`CMP-05`、`ACT-03`、`BEN-04` |
| 12 | [docs/plans/draft/l2-industrial-observation-plan.md](../../docs/plans/draft/l2-industrial-observation-plan.md) | `6a4845ada3188d8cd9f65df50da968162f739a6b` | `9e632c2a04bd19cba30a15631e345b65e21f19b3` | `BRG-08`、`OBS-05`、`ACT-05`、`BEN-09` |
| 13 | [docs/plans/draft/l2-m2-wave1-plan.md](../../docs/plans/draft/l2-m2-wave1-plan.md) | `a99c98438cbe275c89f9242c6555e47dc6437419` | `67d882256351d44c4f690e480b24566c67d31ba2` | `BRG-03`、`ACT-02`、`BEN-03` |
| 14 | [docs/plans/draft/l2-mining-expansion-plan.md](../../docs/plans/draft/l2-mining-expansion-plan.md) | `012f93c37ec244ae0cc69af86bc470f07e75bc45` | `eaf90fb1c7a29e7c2623363738e98b22be3fc6b5` | `BRG-05`、`OBS-03`、`CMP-06` |
| 15 | [docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md) | `173fb3bc9cf62c96023d0ba1132d7078af04d02e` | `6e4049e540855f3c25066abe445e8d6e498fb165` | `BRG-07`、`OBS-04B`、`CMP-09`、`CMP-07`、`ACT-04`、`BEN-08B` |
| 16 | [docs/plans/draft/l2-silicon-supply-plan.md](../../docs/plans/draft/l2-silicon-supply-plan.md) | `8dd6395861f5fa01e47ab78761f37928d358b1e1` | `a64a3d699433478a2179028d55cd4dbc795d110f` | `CMP-32` |
| 17 | [docs/plans/draft/log-03-01-logistics-evaluator-plan.md](../../docs/plans/draft/log-03-01-logistics-evaluator-plan.md) | `6b16ad4c51753d0181141e0d0878182e2581fa8a` | `71c3b876b5cae0cc89fd9e29404948671ab0eefa` | `LOG-03` |
| 18 | [docs/plans/draft/mcp-production-balance.md](../../docs/plans/draft/mcp-production-balance.md) | `3bac8bd2ad8ecba68525485247853ca5a49b1818` | `1092c790d0a0ab056e771e08349a1de46b6b5ca3` | `CMP-08B` |
| 19 | [docs/plans/draft/production-mine-routing-plan.md](../../docs/plans/draft/production-mine-routing-plan.md) | `0effbbe16fd011a0d9f0f78f3dd3252e13a279f0` | `6a91101d40f559b25538101a5382715d689d8ee4` | `LOG-02` |
| 20 | [docs/plans/draft/task-dispatch-view.md](../../docs/plans/draft/task-dispatch-view.md) | `67b1544494c1599d45a77dde7c6ec7261a895b5f` | `8544e23d197920b432fb969243d1b1f9cf99d5c2` | `GOV-03` |

## 三、9 份派发清单 / 39 个任务包 / 49 张任务卡等价补签锚点

各任务包按 `setId` 与 `pkgId` 列出原 `decisionRef`、新旧计划 blob 与等价 `<!-- Gate2: ... -->` 机器锚点：

### GOV-03

- 所属领域：`GOV`
- 计划文档：[docs/plans/draft/task-dispatch-view.md](../../docs/plans/draft/task-dispatch-view.md)
- 原 `decisionRef`：`26a44eeea97a0a0573f5d02ed298e5a5c80f8616:docs/plans/task-dispatch-view-gate2.md#gov-03`
- 计划 blob 变更：`67b1544494c1599d45a77dde7c6ec7261a895b5f` → `8544e23d197920b432fb969243d1b1f9cf99d5c2`
- 关联任务卡（1 张）：`GOV-03-01`

<!-- Gate2: GOV-03-01 8544e23d197920b432fb969243d1b1f9cf99d5c2 0e42b4edb6d6de89a11d016e14038ff8224bdddf96022531d27e7ac391d58cce -->

### BRG-02

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/brg-02-01-planning-bridge-plan.md](../../docs/plans/draft/brg-02-01-planning-bridge-plan.md)
- 原 `decisionRef`：`660a2d343784ad831f19dd089e90f4156e1bca43:docs/plans/brg-02-01-gate2.md#brg-02-01`
- 计划 blob 变更：`cfaa74798e0ef334c2e49542c03da55ef4446026` → `2186601cb74bc0b9de66ee5e8c10bc7954b023a0`
- 关联任务卡（1 张）：`BRG-02-01`

<!-- Gate2: BRG-02-01 2186601cb74bc0b9de66ee5e8c10bc7954b023a0 01ed9307b308a005c8b9305d68c44ef5b6a4b566e3cbb9ba2c916ab1f7993e71 -->

### BRG-03

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-m2-wave1-plan.md](../../docs/plans/draft/l2-m2-wave1-plan.md)
- 原 `decisionRef`：`15601be5075bc88d4535ff67460e54c0fd273378:docs/plans/l2-m2-wave1-gate2.md#brg-03-01`
- 计划 blob 变更：`a99c98438cbe275c89f9242c6555e47dc6437419` → `67d882256351d44c4f690e480b24566c67d31ba2`
- 关联任务卡（1 张）：`BRG-03-01`

<!-- Gate2: BRG-03-01 67d882256351d44c4f690e480b24566c67d31ba2 41e8a364df2b8ae9e0578916e83edfeadbe59bf5815d0b20cf16369b9810f31a -->

### BRG-04

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#brg-04`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（1 张）：`BRG-04-01`

<!-- Gate2: BRG-04-01 1439d8b39cb68573e04504ce2f95238de01bc13e 40dce9ce7d9b5aaac0109e7210a61b8ff0fcb55143e970fa8ab70cd569b3bdb0 -->

### BRG-05

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-mining-expansion-plan.md](../../docs/plans/draft/l2-mining-expansion-plan.md)
- 原 `decisionRef`：`e1c836aeeecfcb4512bebb3c6fee92055f4067bf:docs/plans/l2-mining-expansion-gate2.md#brg-05`
- 计划 blob 变更：`012f93c37ec244ae0cc69af86bc470f07e75bc45` → `eaf90fb1c7a29e7c2623363738e98b22be3fc6b5`
- 关联任务卡（1 张）：`BRG-05-01`

<!-- Gate2: BRG-05-01 eaf90fb1c7a29e7c2623363738e98b22be3fc6b5 ee0b0aee4a020893d29aef09b21c7e5a72aaf3f62ed93f0021e48279451b6457 -->

### BRG-06

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-copper-lead-mcp-plan.md](../../docs/plans/draft/l2-copper-lead-mcp-plan.md)
- 原 `decisionRef`：`6281431e272c7ee4457533acb44b4d66b0de9034:docs/plans/l2-copper-lead-mcp-gate2.md#brg-06`
- 计划 blob 变更：`bf71a4f0fab7da102d2d643e6aad3e1e5235528b` → `52084ba2c0b20c09279baade337efd1db6b55c01`
- 关联任务卡（1 张）：`BRG-06-01`

<!-- Gate2: BRG-06-01 52084ba2c0b20c09279baade337efd1db6b55c01 c0119c72f90938f98164bdd590466da91fd5f3f95506405cfd994d12005519a8 -->

### BRG-07

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#brg-07`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（1 张）：`BRG-07-01`

<!-- Gate2: BRG-07-01 6e4049e540855f3c25066abe445e8d6e498fb165 bd44507005dd7aa5958271235d71e58bce0b94100b20119fe3bab41c23a8e012 -->

### BRG-08

- 所属领域：`BRG`
- 计划文档：[docs/plans/draft/l2-industrial-observation-plan.md](../../docs/plans/draft/l2-industrial-observation-plan.md)
- 原 `decisionRef`：`def1fbee1166aaf12d92a06844b6f7a9b360525b:docs/plans/l2-industrial-observation-gate2.md#brg-08`
- 计划 blob 变更：`6a4845ada3188d8cd9f65df50da968162f739a6b` → `9e632c2a04bd19cba30a15631e345b65e21f19b3`
- 关联任务卡（2 张）：`BRG-08-01`、`BRG-08-02`

<!-- Gate2: BRG-08-01 9e632c2a04bd19cba30a15631e345b65e21f19b3 9958df63611be09fb7a691b9a6c0eeb6ab40b9641f07cbd48ec03a56040094b4 -->
<!-- Gate2: BRG-08-02 9e632c2a04bd19cba30a15631e345b65e21f19b3 660bf85b02fb528ec2a4316e4aa43336fe37b49e5310c8f8ae271230af941dba -->

### KNW-03

- 所属领域：`KNW`
- 计划文档：[docs/plans/draft/knw-03-01-tmi-fidelity-plan.md](../../docs/plans/draft/knw-03-01-tmi-fidelity-plan.md)
- 原 `decisionRef`：`660a2d343784ad831f19dd089e90f4156e1bca43:docs/plans/knw-03-01-gate2.md#knw-03-01`
- 计划 blob 变更：`20a97b79811037e85f334f4a0647eb6991caa59c` → `37912edd9ad152ef00f38bdca65cb121828306f9`
- 关联任务卡（1 张）：`KNW-03-01`

<!-- Gate2: KNW-03-01 37912edd9ad152ef00f38bdca65cb121828306f9 548b65e87504f3ba8d0c1f230517a68be1270e5f8e40cc693285fbfb62a83477 -->

### OBS-02

- 所属领域：`OBS`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#obs-02`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（1 张）：`OBS-02-01`

<!-- Gate2: OBS-02-01 1439d8b39cb68573e04504ce2f95238de01bc13e c37d9251d453318b676aa0cdb3efe5a6b40d0e9809e791997761c580f408e63b -->

### OBS-03

- 所属领域：`OBS`
- 计划文档：[docs/plans/draft/l2-mining-expansion-plan.md](../../docs/plans/draft/l2-mining-expansion-plan.md)
- 原 `decisionRef`：`e1c836aeeecfcb4512bebb3c6fee92055f4067bf:docs/plans/l2-mining-expansion-gate2.md#obs-03`
- 计划 blob 变更：`012f93c37ec244ae0cc69af86bc470f07e75bc45` → `eaf90fb1c7a29e7c2623363738e98b22be3fc6b5`
- 关联任务卡（1 张）：`OBS-03-01`

<!-- Gate2: OBS-03-01 eaf90fb1c7a29e7c2623363738e98b22be3fc6b5 1e3955c56732bf32db4cd066326335e01f18e0c3690b0aa75a28fccff8368a45 -->

### OBS-04

- 所属领域：`OBS`
- 计划文档：[docs/plans/draft/l2-copper-lead-mcp-plan.md](../../docs/plans/draft/l2-copper-lead-mcp-plan.md)
- 原 `decisionRef`：`6281431e272c7ee4457533acb44b4d66b0de9034:docs/plans/l2-copper-lead-mcp-gate2.md#obs-04`
- 计划 blob 变更：`bf71a4f0fab7da102d2d643e6aad3e1e5235528b` → `52084ba2c0b20c09279baade337efd1db6b55c01`
- 关联任务卡（1 张）：`OBS-04-01`

<!-- Gate2: OBS-04-01 52084ba2c0b20c09279baade337efd1db6b55c01 81a78a03712f34a1881a5923c80dc9c3cef1e95b63dfbd6b310ce3ba559ae283 -->

### OBS-04B

- 所属领域：`OBS`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#obs-04b`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（1 张）：`OBS-04-02`

<!-- Gate2: OBS-04-02 6e4049e540855f3c25066abe445e8d6e498fb165 90a8d94fb83539aeca92a7d907ef590c769f9d4233cac3101013e23256fcb16b -->

### OBS-05

- 所属领域：`OBS`
- 计划文档：[docs/plans/draft/l2-industrial-observation-plan.md](../../docs/plans/draft/l2-industrial-observation-plan.md)
- 原 `decisionRef`：`def1fbee1166aaf12d92a06844b6f7a9b360525b:docs/plans/l2-industrial-observation-gate2.md#obs-05`
- 计划 blob 变更：`6a4845ada3188d8cd9f65df50da968162f739a6b` → `9e632c2a04bd19cba30a15631e345b65e21f19b3`
- 关联任务卡（2 张）：`OBS-05-01`、`OBS-05-02`

<!-- Gate2: OBS-05-01 9e632c2a04bd19cba30a15631e345b65e21f19b3 a342e4967a9e9e2b99b918247a5b1121a00a9cbf9a207d91eeab8b0456519292 -->
<!-- Gate2: OBS-05-02 9e632c2a04bd19cba30a15631e345b65e21f19b3 b335cd139aa7cb14ed548938a32bb6f47fd0f75f93f01b4d5f2373cd7313dad0 -->

### LOG-02

- 所属领域：`LOG`
- 计划文档：[docs/plans/draft/production-mine-routing-plan.md](../../docs/plans/draft/production-mine-routing-plan.md)
- 原 `decisionRef`：`b31cf2f89301acce33c5cfb8fdbfc01c8a6e0103:docs/plans/production-mine-routing-gate2.md#log-02-01`
- 计划 blob 变更：`0effbbe16fd011a0d9f0f78f3dd3252e13a279f0` → `6a91101d40f559b25538101a5382715d689d8ee4`
- 关联任务卡（1 张）：`LOG-02-01`

<!-- Gate2: LOG-02-01 6a91101d40f559b25538101a5382715d689d8ee4 8fc3ba9481e667e97d70cdfdcd09f42cee07b32cb571814d5edc625db866cde4 -->

### LOG-03

- 所属领域：`LOG`
- 计划文档：[docs/plans/draft/log-03-01-logistics-evaluator-plan.md](../../docs/plans/draft/log-03-01-logistics-evaluator-plan.md)
- 原 `decisionRef`：`61da5ce4afa951b3b4dfee41d76dc726a8bc668e:docs/plans/log-03-01-gate2.md#log-03-01`
- 计划 blob 变更：`6b16ad4c51753d0181141e0d0878182e2581fa8a` → `71c3b876b5cae0cc89fd9e29404948671ab0eefa`
- 关联任务卡（1 张）：`LOG-03-01`

<!-- Gate2: LOG-03-01 71c3b876b5cae0cc89fd9e29404948671ab0eefa ecd61c8e27df1417c4c73aea84ae13c94336e61ea70d6a01a803d885d5b27689 -->

### PWR-02

- 所属领域：`PWR`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#pwr-02`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（1 张）：`PWR-02-01`

<!-- Gate2: PWR-02-01 1439d8b39cb68573e04504ce2f95238de01bc13e ef2d5dc3761bffb99c439b402c0d634e6f74480c3db9134109a1541de4fefef4 -->

### CMP-04

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/cmp-04-01-planning-contracts-plan.md](../../docs/plans/draft/cmp-04-01-planning-contracts-plan.md)
- 原 `decisionRef`：`1938eccdfbb28b0c3ef7239f6b4e5f1721d15bdb:docs/plans/cmp-04-01-gate2.md#cmp-04-01`
- 计划 blob 变更：`39eae8dd7eab3d3d3c8a0603947df7f15ed79883` → `3821e7276cbf074555844ff68fd5dcec8ec59e53`
- 关联任务卡（1 张）：`CMP-04-01`

<!-- Gate2: CMP-04-01 3821e7276cbf074555844ff68fd5dcec8ec59e53 8c18297d6cb7bc0e1de83b749668f98759da35a3146eb70dc76d1695066dca92 -->

### CMP-04B

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/cmp-04-02-production-network-plan.md](../../docs/plans/draft/cmp-04-02-production-network-plan.md)
- 原 `decisionRef`：`e9edffbe5028b3ac02ba036ce2aa5f84698d3280:docs/plans/cmp-04-02-gate2.md#cmp-04-02`
- 计划 blob 变更：`5878d095f7db5caac49761a0bc87775fa8930e26` → `2af42d02c80eea6030e4aba19c8b9bbf5b3a22bd`
- 关联任务卡（1 张）：`CMP-04-02`

<!-- Gate2: CMP-04-02 2af42d02c80eea6030e4aba19c8b9bbf5b3a22bd 62de299e2d830eb1900b03e8e54a23fb474af875c69682f10c1f001c9293fdbe -->

### CMP-04C

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/cmp-04-03-spatial-candidates-plan.md](../../docs/plans/draft/cmp-04-03-spatial-candidates-plan.md)
- 原 `decisionRef`：`e9edffbe5028b3ac02ba036ce2aa5f84698d3280:docs/plans/cmp-04-03-gate2.md#cmp-04-03`
- 计划 blob 变更：`e365c260a1687723c04c98215216ddcd9c455665` → `a1e17adf457939de46d473668a3b2947e393d294`
- 关联任务卡（1 张）：`CMP-04-03`

<!-- Gate2: CMP-04-03 a1e17adf457939de46d473668a3b2947e393d294 a853e840ddf54e929b76a0652ed0d2d8d4d7e119f0d2fe4404e87dffff7499fe -->

### CMP-04D

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/cmp-04-04-solver-cli-plan.md](../../docs/plans/draft/cmp-04-04-solver-cli-plan.md)
- 原 `decisionRef`：`3b558002f6f8b6cd20ac15c8d5accb1b263d01a1:docs/plans/cmp-04-04-gate2.md#cmp-04-04`
- 计划 blob 变更：`61cc50ecb9928a8aa1310f872838a09a356bdd68` → `19a970ca3d0116446159058ac3658708d004fcf8`
- 关联任务卡（1 张）：`CMP-04-04`

<!-- Gate2: CMP-04-04 19a970ca3d0116446159058ac3658708d004fcf8 0a41a5e611adac0934b4611849f36140b1fb7cd0c612a527ab67c199c4eb787a -->

### CMP-05

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#cmp-05`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（3 张）：`CMP-05-01`、`CMP-05-02`、`CMP-05-03`

<!-- Gate2: CMP-05-01 1439d8b39cb68573e04504ce2f95238de01bc13e 6ddf778e454f83d4a12e5d4fcd766f94072b3511e90de5e568f65da3cf7b954b -->
<!-- Gate2: CMP-05-02 1439d8b39cb68573e04504ce2f95238de01bc13e 1e7902c07be9abaa4dfe90ed94b7d09ba9e6aa1f0e99558c67f2e549c6c7f467 -->
<!-- Gate2: CMP-05-03 1439d8b39cb68573e04504ce2f95238de01bc13e b6e47919a3b50697317c391ae9a1ccbe62db5ac1470960c9e1a72f4e69c43bdc -->

### CMP-06

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/l2-mining-expansion-plan.md](../../docs/plans/draft/l2-mining-expansion-plan.md)
- 原 `decisionRef`：`e1c836aeeecfcb4512bebb3c6fee92055f4067bf:docs/plans/l2-mining-expansion-gate2.md#cmp-06`
- 计划 blob 变更：`012f93c37ec244ae0cc69af86bc470f07e75bc45` → `eaf90fb1c7a29e7c2623363738e98b22be3fc6b5`
- 关联任务卡（2 张）：`CMP-06-01`、`CMP-06-02`

<!-- Gate2: CMP-06-01 eaf90fb1c7a29e7c2623363738e98b22be3fc6b5 a05ad259c0674f1d1a8978bf79eb6c703dc90d4106429a2afaf4406913a1d027 -->
<!-- Gate2: CMP-06-02 eaf90fb1c7a29e7c2623363738e98b22be3fc6b5 62c8950dd5aab62e95963812f3fbddca9475dd193fdada71efca4e5fe7a4624a -->

### CMP-08B

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/mcp-production-balance.md](../../docs/plans/draft/mcp-production-balance.md)
- 原 `decisionRef`：`616a20023dbcc6e5cefe76116e608fe106478890:docs/plans/mcp-production-balance-gate2.md#cmp-08b`
- 计划 blob 变更：`3bac8bd2ad8ecba68525485247853ca5a49b1818` → `1092c790d0a0ab056e771e08349a1de46b6b5ca3`
- 关联任务卡（1 张）：`CMP-08-02`

<!-- Gate2: CMP-08-02 1092c790d0a0ab056e771e08349a1de46b6b5ca3 d7cea75d796d7d148ff2c9c247b6b8eba8e1d326983a056041a6997e1c572f20 -->

### CMP-09

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#cmp-09`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（1 张）：`CMP-09-01`

<!-- Gate2: CMP-09-01 6e4049e540855f3c25066abe445e8d6e498fb165 4394e91c2fa89f18dee7cd338a7908d35de10f66246f3c4f69e5a188b0862423 -->

### CMP-07

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#cmp-07`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（1 张）：`CMP-07-01`

<!-- Gate2: CMP-07-01 6e4049e540855f3c25066abe445e8d6e498fb165 84ff13c5bfcc8b04228254ba30cfeeffbe08b75c4349709ba41abe6eefb3e741 -->

### CMP-32

- 所属领域：`CMP`
- 计划文档：[docs/plans/draft/l2-silicon-supply-plan.md](../../docs/plans/draft/l2-silicon-supply-plan.md)
- 原 `decisionRef`：`5b36ae2ffb9fa06f34e6dbb0d8ab9171e5c451d7:docs/plans/l2-silicon-supply-gate2.md#cmp-32`
- 计划 blob 变更：`8dd6395861f5fa01e47ab78761f37928d358b1e1` → `a64a3d699433478a2179028d55cd4dbc795d110f`
- 关联任务卡（1 张）：`CMP-32-01`

<!-- Gate2: CMP-32-01 a64a3d699433478a2179028d55cd4dbc795d110f b9744b817479e5fa7d877ab9899bc59be25d461993c6bd28663e8f44878f9d18 -->

### ACT-02

- 所属领域：`ACT`
- 计划文档：[docs/plans/draft/l2-m2-wave1-plan.md](../../docs/plans/draft/l2-m2-wave1-plan.md)
- 原 `decisionRef`：`15601be5075bc88d4535ff67460e54c0fd273378:docs/plans/l2-m2-wave1-gate2.md#act-02`
- 计划 blob 变更：`a99c98438cbe275c89f9242c6555e47dc6437419` → `67d882256351d44c4f690e480b24566c67d31ba2`
- 关联任务卡（2 张）：`ACT-02-01`、`ACT-02-02`

<!-- Gate2: ACT-02-01 67d882256351d44c4f690e480b24566c67d31ba2 4f98de70c14a139bf0c2cd4b70dc3bc154f78e405280476b3fb251ed7c49f7eb -->
<!-- Gate2: ACT-02-02 67d882256351d44c4f690e480b24566c67d31ba2 61cff3746947662535e6a344fd485512c5f1b9b2bdd2808f7f32d562266590cf -->

### ACT-03

- 所属领域：`ACT`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#act-03`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（2 张）：`ACT-03-01`、`ACT-03-02`

<!-- Gate2: ACT-03-01 1439d8b39cb68573e04504ce2f95238de01bc13e b19d876d46afec70bc4f13a1cc9b33e701e3628f30dc0d6ee078f5af90ce5192 -->
<!-- Gate2: ACT-03-02 1439d8b39cb68573e04504ce2f95238de01bc13e ba85be9c3ea92092e4a0b20b346e85893635bbce27c5c2b09fc042fbf5f6b953 -->

### ACT-04

- 所属领域：`ACT`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#act-04`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（2 张）：`ACT-04-01`、`ACT-04-02`

<!-- Gate2: ACT-04-01 6e4049e540855f3c25066abe445e8d6e498fb165 fec7c41b07341cc7d0afaec383234086477c1a6c38cb97f864cfa63c486aec48 -->
<!-- Gate2: ACT-04-02 6e4049e540855f3c25066abe445e8d6e498fb165 1515c673f62329313aa000aa4b49e89d9f2ba38ad46c063c4665a1e158e772bf -->

### ACT-05

- 所属领域：`ACT`
- 计划文档：[docs/plans/draft/l2-industrial-observation-plan.md](../../docs/plans/draft/l2-industrial-observation-plan.md)
- 原 `decisionRef`：`def1fbee1166aaf12d92a06844b6f7a9b360525b:docs/plans/l2-industrial-observation-gate2.md#act-05`
- 计划 blob 变更：`6a4845ada3188d8cd9f65df50da968162f739a6b` → `9e632c2a04bd19cba30a15631e345b65e21f19b3`
- 关联任务卡（1 张）：`ACT-05-01`

<!-- Gate2: ACT-05-01 9e632c2a04bd19cba30a15631e345b65e21f19b3 533345c390dc2b8892f8e1c97dae8cbee4ca56df182aaac073fa4c489622437d -->

### BEN-03

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-m2-wave1-plan.md](../../docs/plans/draft/l2-m2-wave1-plan.md)
- 原 `decisionRef`：`15601be5075bc88d4535ff67460e54c0fd273378:docs/plans/l2-m2-wave1-gate2.md#ben-03-01`
- 计划 blob 变更：`a99c98438cbe275c89f9242c6555e47dc6437419` → `67d882256351d44c4f690e480b24566c67d31ba2`
- 关联任务卡（1 张）：`BEN-03-01`

<!-- Gate2: BEN-03-01 67d882256351d44c4f690e480b24566c67d31ba2 a5f19f128cf6bdd99c6899d6f7f7b5b88c955ddf044dac4ab2254a7831ec272c -->

### BEN-04

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-four-pilots-plan.md](../../docs/plans/draft/l2-four-pilots-plan.md)
- 原 `decisionRef`：`98e943c02b6f3720df977393829ae632bd54b7c9:docs/plans/l2-four-pilots-gate2.md#ben-04`
- 计划 blob 变更：`4dda2dbd1e30e76b723f3002343738e6ffed5332` → `1439d8b39cb68573e04504ce2f95238de01bc13e`
- 关联任务卡（1 张）：`BEN-04-01`

<!-- Gate2: BEN-04-01 1439d8b39cb68573e04504ce2f95238de01bc13e 4fb2695966507aeebc902773e6ee3a5437f121bc1ef0a5ecf19080d189fd6c53 -->

### BEN-08

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-copper-lead-mcp-plan.md](../../docs/plans/draft/l2-copper-lead-mcp-plan.md)
- 原 `decisionRef`：`6281431e272c7ee4457533acb44b4d66b0de9034:docs/plans/l2-copper-lead-mcp-gate2.md#ben-08`
- 计划 blob 变更：`bf71a4f0fab7da102d2d643e6aad3e1e5235528b` → `52084ba2c0b20c09279baade337efd1db6b55c01`
- 关联任务卡（2 张）：`BEN-08-01`、`BEN-08-02`

<!-- Gate2: BEN-08-01 52084ba2c0b20c09279baade337efd1db6b55c01 826b227781434467321966e7dd8221253a950d12b597530c8f24747ee1e9539c -->
<!-- Gate2: BEN-08-02 52084ba2c0b20c09279baade337efd1db6b55c01 564d008be127cdd5295cb2348f1fadb5c6c43c24c4ccc23240a7c0437bb05308 -->

### BEN-08C

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-bridge-joint-test-plan.md](../../docs/plans/draft/l2-bridge-joint-test-plan.md)
- 原 `decisionRef`：`69e0a1a2fd48a9a4f81a863d24a08318f7bef7e1:docs/plans/l2-bridge-joint-test-gate2.md#ben-08c`
- 计划 blob 变更：`1f93fed8a7765ac77005f58978c58cf1e340bd43` → `8e3c131d4869741756caedf1403142d1d969dbdc`
- 关联任务卡（1 张）：`BEN-08-03`

<!-- Gate2: BEN-08-03 8e3c131d4869741756caedf1403142d1d969dbdc 7d78a0fafe9168215dcf5feff57486f649d72641cecee51b31ae8ed31b4b47cf -->

### BEN-08B

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-multi-cluster-mcp-plan.md](../../docs/plans/draft/l2-multi-cluster-mcp-plan.md)
- 原 `decisionRef`：`6e46d5e0fde2da75a457a818288d26ee3f1d4158:docs/plans/l2-multi-cluster-mcp-gate2.md#ben-08b`
- 计划 blob 变更：`173fb3bc9cf62c96023d0ba1132d7078af04d02e` → `6e4049e540855f3c25066abe445e8d6e498fb165`
- 关联任务卡（1 张）：`BEN-08-04`

<!-- Gate2: BEN-08-04 6e4049e540855f3c25066abe445e8d6e498fb165 e775001dffe096a92c41c85580a017e8c9c70f5ca74a8c437816c8bc70a02281 -->

### BEN-09

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/l2-industrial-observation-plan.md](../../docs/plans/draft/l2-industrial-observation-plan.md)
- 原 `decisionRef`：`def1fbee1166aaf12d92a06844b6f7a9b360525b:docs/plans/l2-industrial-observation-gate2.md#ben-09`
- 计划 blob 变更：`6a4845ada3188d8cd9f65df50da968162f739a6b` → `9e632c2a04bd19cba30a15631e345b65e21f19b3`
- 关联任务卡（2 张）：`BEN-09-01`、`BEN-09-02`

<!-- Gate2: BEN-09-01 9e632c2a04bd19cba30a15631e345b65e21f19b3 e7c0499cc4d562a2ca38d7e3c9557c9aca18e949e29332a078dc468f280f7477 -->
<!-- Gate2: BEN-09-02 9e632c2a04bd19cba30a15631e345b65e21f19b3 d65890cffe23e2afbedf7ed33bd826087c1e21f4c9a752f983ab89989d8a2a76 -->

### BEN-25

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/industrial-lab-joint.md](../../docs/plans/draft/industrial-lab-joint.md)
- 原 `decisionRef`：`fb4fdef6ac0031a6654c883bacbdfcd37cc7c7e7:docs/plans/industrial-lab-joint-gate2.md#ben-25`
- 计划 blob 变更：`781dc01274ae499a2125400f27d412fe299b8cc4` → `dbc9bcaab09465dd232db9faec4c8764c3075859`
- 关联任务卡（1 张）：`BEN-25-01`

<!-- Gate2: BEN-25-01 dbc9bcaab09465dd232db9faec4c8764c3075859 70a65388b89b4e0d8da204ae5b2d64415f694cfe33ca2b44daf4957966d28c16 -->

### BEN-26

- 所属领域：`BEN`
- 计划文档：[docs/plans/draft/industrial-lab-visual-analysis.md](../../docs/plans/draft/industrial-lab-visual-analysis.md)
- 原 `decisionRef`：`a3165a3f03b62f5e7fa7b3835b748b00c6868b46:docs/plans/industrial-lab-visual-analysis-gate2.md#ben-26`
- 计划 blob 变更：`56ffc13c3692399b88fa8667f96cd9acb3102660` → `29700dd6fe3335fb469e7e1fd5dbcb55c36f7791`
- 关联任务卡（1 张）：`BEN-26-01`

<!-- Gate2: BEN-26-01 29700dd6fe3335fb469e7e1fd5dbcb55c36f7791 96ca56efa07d0d68c22e05653e83b507e9e1d28eaad051d71691ca3206300f55 -->
