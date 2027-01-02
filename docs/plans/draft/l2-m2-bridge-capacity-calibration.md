# L2 M2 桌面桥容量标定规范

> 类别：计划
> 说明：实测采样规范
> 阶段：待隔离桌面采样与项目所有者审核
> 适用范围：Mindustry bridge-conveyor 的方向/跨度分层样本，以及独立的核心接收门样本

## 1. 目标与边界

本规范定义在隔离桌面 runtime 中采集桥容量证据的步骤。计算模块只依据原始库存差、游戏 tick、运行环境指纹和证据引用判定样本，不启动游戏，也不产生理论容量或预填实测值。

每个结果必须按方向、跨度、物品、桥方块、拓扑和测量目标保留为独立 stratum。桥对通过率记为 bridge_pair K；核心单独接收门记为 core_receive K。两种 K 不合并，也不得把不同方向、跨度或物品的结果平均成一个 profile。

既有桥流的外部保留量 E 在没有独立、可审核的外部流量上界证据时保持 unknown。隔离实验测得的窗口流量不能证明既有流量的 E。游戏内 60 / transportTime 等理论值只能用于交叉检查，不能写成实测 K。

本规范没有提供任何桥容量数值。只有项目所有者完成隔离桌面实测并审核原始证据后，后续 profile 工作才可引用通过审核的 K。

## 2. 环境和记录前置条件

1. 使用新建的隔离测试 runtime 和自定义测试地图；禁止加载 Steam 存档或触碰用户存档。
2. 桌面运行，固定为 headless=false、godMode=false、infiniteResources=false。不得注入物品、关闭正常规则或伪造波次、库存、队列状态。
3. 固定并记录游戏版本、server-release.jar / 内容数据摘要、rules fingerprint、map fingerprint、物品 ID、bridge block ID、方向和跨度。测试中有任何一个指纹变化，就开始新的标定记录。
4. 运行期间不得暂停游戏；不得有其它采矿、制造、核心输入或 sink 消费。每个桥对两端和 link 必须读回正确。
5. 上游持续供给应高于观测到的桥段输出平台；建议至少留出 20% 余量。采样期间 source 不得饥饿，sink/core 接收位置不得满仓，且下游不得反压。
6. 每个 stratum 的证据应覆盖布局、端点坐标/link、环境与指纹、库存和 tick 读数，以及任何足以证明 source 未饥饿、sink 未饱和、无其它输入的状态。证据引用须稳定可复核，例如本地日志或截图的相对标识。

若无法证明任一前置条件，停止该 stratum 并记为 unknown；不要把受饥饿、饱和、混流或不明干扰的速率解释为桥容量。

## 3. A/B/C 拓扑

| 组别 | 布局与隔离要求 | 允许记录的测量目标 |
| --- | --- | --- |
| A. 单桥直连 | 稳定高供给进入一个 bridge sender/receiver，接收端直接进入独立、无消费 sink。按方向和跨度分别布置。 | 专用 sink 的库存净增对应一个 bridge pair 的 K。 |
| B. 两路汇入一桥 | 两条独立输入支路先汇入同一个 sender，再经过同一 bridge pair 到独立 sink。记录两路供给和桥后总量。 | 只记录共享 bridge pair 的总 K；两条输入不代表两份桥容量，不得相加。 |
| C. 桥落地入核心 | 高供给通过 bridge pair，接收端经专用出料路径进入一个指定 core receive port。禁止其它 core 输入和消费。 | 若能独立隔离与观测桥段，可记 bridge pair K；只有接收门也可独立证明时，另建 core receive K stratum。 |

C 组若只看核心总库存而无法区分桥段限制和核心接收限制，只能记录该端到端场景，不能同时声称测得两个独立 K。桥端坐标、link、方向和跨度仍需逐项记录。

## 4. 采样步骤与判据

对每个方向/跨度/物品/测量目标组合单独采样。完成布局和 link 读回后：

1. 记录预热起止游戏 tick，预热恰好 600 tick；预热库存不计入速率窗口。
2. 预热后连续采 3 轮，每轮 5 个窗口，每窗恰好 600 game tick。共 15 个窗口，窗口和轮次之间不得有 tick 缺口或重叠；轮间不另插预热。
3. 每个窗口记录 start/end game tick、专用 sink 的 start/end 库存、source 是否饥饿、sink 是否满仓、是否有其它输入、bridge link 是否验证，以及运行时版本/摘要和 evidenceRefs。
4. 每窗速率按 rate = (sinkItemsEnd - sinkItemsStart) × 60 / (endGameTick - startGameTick) 计算，单位为 item/s。负库存差、错误 tick 长度或无法计算的窗口拒收。
5. 一轮 5 窗的轮内离散为 (max(rate) - min(rate)) / median(rate)，必须 ≤ 5%。三轮各自 median 的轮间离散为 (max(runMedian) - min(runMedian)) / median(runMedian)，必须 ≤ 10%。
6. 只有所有 15 窗均有效且两个稳定性门槛通过，该 stratum 才合格。保守 K 是该 stratum 全部 15 个合格窗口速率的最低值。保留原始值和复算值，不做四舍五入后再判门。

来源饥饿、sink 满仓、其它输入、未验证 link、证据缺失、版本或内容摘要不匹配，任一出现即拒收该 stratum。轮内或轮间超限也拒收；修复布局后须从新的预热开始完整重采，不得只挑选有利窗口。

## 5. 原始 JSON 记录模板

下面是可复制的 JSON 骨架；它只展示一条窗口记录以便填写。正式记录须将 repeats 扩成 repeatIndex 1、2、3 三项，每项各含 windowIndex 1 至 5 的五条窗口；tick 连续，全部字段填入实测或实际观察值。空字符串、null 和空证据列表表示尚未采样，不能通过计算门禁。

    {
      "schemaVersion": 1,
      "calibrationId": "",
      "expectedEnvironment": {
        "gameVersion": "",
        "contentDataDigest": "",
        "rulesFingerprint": "",
        "mapFingerprint": ""
      },
      "strata": [
        {
          "stratumId": "",
          "topology": "single_bridge_direct",
          "itemId": "",
          "bridgeBlockId": "",
          "direction": "east_to_west",
          "spanTiles": 0,
          "measurementTarget": {
            "kind": "bridge_pair",
            "sourcePosition": { "x": 0, "y": 0 },
            "destinationPosition": { "x": 0, "y": 0 }
          },
          "warmup": {
            "startGameTick": null,
            "endGameTick": null
          },
          "evidenceRefs": [],
          "repeats": [
            {
              "repeatIndex": 1,
              "windows": [
                {
                  "windowIndex": 1,
                  "startGameTick": null,
                  "endGameTick": null,
                  "sinkItemsStart": null,
                  "sinkItemsEnd": null,
                  "sourceStarved": false,
                  "sinkSaturated": false,
                  "otherInputsPresent": false,
                  "bridgeLinkVerified": false,
                  "observedEnvironment": {
                    "gameVersion": "",
                    "contentDataDigest": "",
                    "rulesFingerprint": "",
                    "mapFingerprint": "",
                    "headless": false,
                    "godMode": false,
                    "infiniteResources": false
                  },
                  "evidenceRefs": []
                }
              ]
            }
          ]
        }
      ]
    }

对于 core receive K，将 topology 设为 bridge_to_core，measurementTarget 改为 kind: core_receive，填写 coreBlockId、coreFacilityId、receivePortId 和 corePosition。不得在一个 measurementTarget 里同时填写桥对 K 与核心 K；需独立 stratum 和独立观测门。

core receive stratum 的 sinkItemsStart/sinkItemsEnd 指定核心接收观察范围内的核心库存；bridge pair stratum 则指专用无消费 sink 库存。两种目标沿用同一库存差字段，但必须分开记录，不能把核心库存净增直接称为桥对通过率。

## 6. 计算结果审核门禁

项目所有者审核每个 stratum 时，至少核对：

1. runtime 隔离、三项环境红线、游戏/内容/rules/map 指纹和本机版本记录；
2. A/B/C 实际拓扑、目标桥对或 core receive port、link、方向、跨度和物品；
3. 15 个窗口的原始库存/tick 与 evidenceRefs，连续性、供给余量、无饥饿、无饱和和无其它输入；
4. 轮内和轮间离散计算，以及由全部合格窗口最低速率得出的保守 K；
5. bridge pair K 与 core receive K 是否独立；外部旧流 E 是否仍为 unknown。

模块输出 accepted=false 时不得写 profile；必须保留结构化 reasonCodes 和完整 strata 供复核。自动计算通过只是审核材料，不代替项目所有者实测签核。通过签核后，再由后续经授权的 profile 任务把带证据的实测值映射到 L2 capacity facts；未经签核不得注入求值器。
