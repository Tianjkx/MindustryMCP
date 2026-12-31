---
id: IND-003
name: 窑炉钢化玻璃产线
version: 1.0.0
status: candidate
category: 03-industry
tool_profile: atomic
source:
  - knowledge/game-params
  - LOGI-001
applicability:
  - Serpulo 已解锁 kiln，拥有可安全取得的 lead 与 sand
  - 需要从两条纯净原料线持续生产 metaglass
verification:
  independent_repro: 0
  novel_env_pass: 0
  cross_session_pass: 0
  failure_count: 0
related_failures: []
updated_at: "2026-12-30"
---

# 窑炉钢化玻璃产线

## 目标

以独立 `lead` 带和 `sand` 带喂 `kiln`，保持稳定供电，将 `metaglass` 从另一侧单向送入核心。

## 适用条件

- 已解锁 `kiln`、`mechanical-drill` / `pneumatic-drill`、`conveyor`、`power-node`。
- 当前 `v8-160.9` 参数库权威配方为 **`lead 1 + sand 1 → metaglass 1`**（不是 `copper + sand`）。
- 存在合法 `lead`、`sand` 矿格与可连通电网。

## 执行原则

1. **核实配方与建造成本**：建造成本为 `copper 60`、`lead 30`、`graphite 30`；运行输入为 `lead 1`、`sand 1`，每 `0.50` 秒产 `metaglass 1`，耗电 `36/s`。严禁把建造成本误当运行原料。
2. **分别算供给**：单台理论消耗 `lead 2/s`、`sand 2/s`，产 `metaglass 2/s`。按硬度、覆盖矿格和 `drillTimeTicks + 50 × hardness` 计算钻头与带数。
3. **双输入分开**：`lead` 与 `sand` 各走独立带，进入 2×2 `kiln` 不同侧；严禁共用 `router` 或未过滤 `belt`。`junction` 仅作正交交叉并建后核对两路仍分离；错层时优先使用端点独立的桥。
4. **电网覆盖负载**：通过 `power-node` 连通电源，`inspect_power_network` 确认 `kiln` 与发电设备同一连通组件；将全部其它耗电建筑计入 `neededPerSec`。
5. **产品出口单向**：从 `kiln` 不同侧用 `conveyor` 将 `metaglass` 送入核心入口；严禁 `router` 直贴产品出口。使用 `inspect_logistics` 与建筑物料快照排除断头、对顶与阻塞。
6. **窗口验收**：`BuildPlan` 清空后检查 `kiln` 状态、`efficiency`、`powerStatus`、输入物料、输出缓冲和核心净增；严格区分理论率、效率估算率与实际库存变化。

## 隔离实测门禁

1. **隔离启动静音**：启动前将隔离 `settings.bin` 的 `musicvol`、`sfxvol`、`ambientvol` 写为整数 `0`，从最终落盘文件读回并核对整数类型和值；`0.0` 不合格，且 `backgroundpause=false`。
2. **自定义地图准入**：自定义 `survival` 地图以 `can_place.canPlace`、`hasResources` 和真实库存判断准入；`get_tech_tree` 的战役解锁状态仅供参考，不能单独判定不可建。`CANNOT_PLACE_ON_TERRAIN` 等地形拒绝单独记录。
3. **建前供需**：放置窑炉或批量蓝图前，按每台钻机实际覆盖矿格分别汇总有效 `lead/s` 与 `sand/s`，逐料对照每台窑炉 `lead 2/s`、`sand 2/s` 的理论需求；任何一料供给不足都阻断目标产能，先增矿、减产或换点。
4. **钻机出口证伪**：`reservedOutput` 只是规划通道提示，不代表引擎真实出料口；逐台核实真实出口侧/朝向、相邻带格的 `can_place` 与实体预检、到接收端的路径，未证实者不计入可交付供给。
5. **异步施工验收**：`batch_actions` 返回 `QUEUED` 或操作表仍为 `RUNNING` 时，不得判成功或开始采样。逐坐标读回目标方块、阵营和朝向，并确认机甲 `BuildPlan` 数量为 `0`。
6. **物流基线与战损分离**：开测前保存 `inspect_logistics` 全图基线、测试线坐标和建筑 ID；按 `code + 坐标/建筑 ID` 对照，只将测试线范围内新增问题记为本线问题，并与地图既有问题、敌波战损分开记录；另记波次、核心 HP 和建筑变化。
7. **采样窗口连续性**：每窗记录真实整数 `startGameTick`、`endGameTick`；只有 `startGameTick === previousEndTick` 才称连续窗口，有间隔则逐段标注，不得拼作连续。若做桥容量标定，窗口链必须严格无缝且每窗恰为 `600` 整数 tick。

## 验收标准

- `kiln` 为 `RUNNING`、`powerStatus >= 0.9`，`lead` 与 `sand` 均有持续供给。
- `inspect_logistics.scanComplete=true`、`truncated=false`；`mixedItemFlowCount`、`missingInputCount`、`blockedOutputCount`、`deadEndBeltCount` 均为 `0`。
- 预热 `1200 tick` 后记录 3 个各 `1800 tick` 的窗口及真实整数 `startGameTick/endGameTick`；各窗按效率估算率 `>= 1.8 metaglass/s`、核心 `metaglass` 净增 `>= 48` 件逐窗核对（期间不建造、不消耗、不转移 `metaglass`）。仅当每窗首尾严格相接时才称连续 3 段，有间隔须逐段报告、不得拼称连续。
- 记录版本、坐标、带向、矿格覆盖、生产窗口与电力数据；状态 `UNKNOWN`、输出率 `unavailable` 或覆盖不全时不得判通过。

## 常见错误

- 把 `copper` 当作 `kiln` 运行原料（`copper` 是建造成本，运行配方要求 `lead`）。
- 只接通一条输入带，靠建筑缓冲误判正常。
- 一台 `60/s` `combustion-generator` 与 `kiln + silicon-smelter` 的 `66/s` 总负载并网。
- `router` 直贴产品出口，或产品带没有实际接收端。
- 仅凭建成或理论产率宣称技能已验证。

## 验证记录

- 已按 `v8-160.9` 参数库核对配比与防混料规范；尚未完成隔离桌面实测。
- 独立复现、跨会话盲测：待验证。
