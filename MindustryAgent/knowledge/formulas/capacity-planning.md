# 定量产能规划计算规范

> **唯一事实来源**：所有参数（配方、耗时、钻速、带速、发电量、耗电量）必须从 `MindustryAgent/knowledge/game-params/` 或 MCP `get_content_info` 实时查询，严禁硬编码或依赖预训练猜测。

## 1. 通用公式

### 下游工厂原料需求率
$$R_{\text{input}} = \frac{q_{\text{input}}}{t_{\text{cycle}}}$$

其中：
- $q_{\text{input}}$：单次配方消耗原料数量（来自 `inputItems[].amount`）
- $t_{\text{cycle}}$：单次生产周期秒数（来自 `craftTimeSeconds`）

### 钻头单台实际产出率
$$R_{\text{drill}} = \frac{1}{t_{\text{drill\_eff}}} \times \frac{c}{s^2} \times \text{boost}$$

其中：
- $s$：钻头边长（如 `mechanical-drill` 为 `2`，总格数 $s^2 = 4$）
- $c$：该钻头实际覆盖的目标矿格数（$1 \le c \le s^2$）
- $t_{\text{drill\_eff}}$：考虑矿物硬度（`item.hardness`）修正后的单次有效钻取时间（Mindustry 原版公式：基础 `drillTimeSeconds + hardness * 0.833...` 或由 `capacityPlanner.ts` 按游戏源码公式统一计算；以 `v8-160.9` 实测校准）
- $\text{boost}$：无液体加速时为 `1`，加水加速时需查 `liquidBoostIntensity`（原版速度倍率为平方关系或按实测校准）

### 所需上游供给设施数（含供给余量）
$$N_{\text{supplier}} = \left\lceil \frac{N_{\text{factory}} \times R_{\text{input}} \times (1 + \text{margin})}{R_{\text{supplier}}} \right\rceil$$

### 所需运输干线数
$$N_{\text{belts}} = \left\lceil \frac{R_{\text{total}}}{R_{\text{belt\_cap}}} \right\rceil$$

其中 $R_{\text{belt\_cap}}$ 来自 `conveyorDisplayedSpeed`（个/秒）。

### 电网功率预算
$$P_{\text{net}} = \sum P_{\text{produced}} - \sum P_{\text{consumed}}$$

主动扩张耗电建筑或准备进入波次前，要求 $P_{\text{net}} \ge 0$（并校验燃料产线能同时供满发电机）。

## 2. 使用方式

- 代码侧统一调用 `agent-runner/src/capacityPlanner.ts` 中的纯函数进行规划，返回精确的钻头数、带道数、理论产出、发电量与余量。
- 规划器输出属于 `PLANNED` 估算值，建成后仍须通过实际物流与产耗检查升格为 `VERIFIED`。
