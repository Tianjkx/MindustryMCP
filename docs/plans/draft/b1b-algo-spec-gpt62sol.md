# B1b 压桥重构实施规约（由 gpt-6.2-sol high 设计）

> 类别：计划

适用入口为 `auto_mine_vein` 的 `bridge-lattice-2x2`。以 `6aa7333` 为实施基线。每个候选由**整组钻头、通向单根的收集树、根到目标的一条主干**组成。三个部分完整通过预检后才提交。整批新增桥对上限为 `8`，桥端独占，因此最多 `16` 个桥端。

## 1. 数据结构和坐标

```java
// dir 表示物料移动方向。E=0, N=1, W=2, S=3。
record Port(int pos, int inDir, PortKind kind) {}
record StateKey(Port port, boolean prevWasBridge, int bridgesUsedInPath,
                int pathLatticeHops, int batchBridgesUsed) {}
record DirectedEdge(Port from, Port to, RouteSegment segment) {}

sealed interface RouteSegment permits BeltStep, JunctionStep, BridgeHop {}
record BeltStep(int pos, int rotation) implements RouteSegment {}
record JunctionStep(int pos, int travelDir, boolean upgrade) implements RouteSegment {}
record BridgeHop(int sender, int receiver, int linkDir,
                 int senderInputDir, int receiverOutputDir,
                 BridgePurpose purpose) implements RouteSegment {}

record DrillSite(int anchor, Rect footprint, BitSet oreMask) {}
record DrillGroup(List<DrillSite> sites, Set<Integer> reservedTiles,
                  BitSet coveredOre, MaterialCost drillCost) {}
```

- `pos = Point2.pack(x, y)`。坐标排序用解包后的 `(y,x)`，方向排序用 `0..3`。`opposite(d) = (d+2)&3`，`axis(d) = d&1`。桥记录里的 `senderInputDir` 仍是物料移动方向。适配 B1b 的 `BridgePair.sourceInputDir` 时传 `opposite(senderInputDir)`，因为旧字段表示从发端看进料邻格的方向。
- `Rect` 用半开区间。钻头左下角为 `(anchorX+offset, anchorY+offset)`，`offset = -(size-1)/2`，保持 Java 整除语义。组内所有矩形格先进入 `reservedTiles`。矿格按 `(y,x)` 固定索引，覆盖用 `oreMask` 并集的 `cardinality()`。
- `B` 为目标矿格的最小闭区间矩形。`C = expand(B, 2) ∩ worldBounds`。边界出口是 `p∈B`、`q=p+Δ(d)∉B` 的有向通口 `p→q`。两出口之间的收束区限定为 `C\B`。**晶格短跳**的整条跨度还须落在 `B` 内，且每格距任一目标矿格或本组钻头足迹的曼哈顿距离 `≤1`。因此包围盒内大片空地也无法取得晶格资格。
- `FlowGraph` 存 `Port → DirectedEdge[]` 及反向邻接表。`PortKind` 至少区分地面入口、桥接收端和目标。交叉器的通道由 `axis(inDir)` 决定，出料方向**恒等于** `inDir`。同一坐标的东西两个方向也保留各自的入口键。建造占位按坐标唯一，物流连通按端口唯一。
- `RouteSegment` 按流向保存。桥是一段原子跳跃，包含两端和接收端出料方向。接收端到邻格的接续由该桥段生成；普通带和交叉器随后按真实顺序进入图。旧 `addRouteEdges` 的「先串所有桥、再接带尾」逻辑应由该序列取代。

## 2. 两阶段求解

### 钻头组、出口和外层循环

晶格相位沿用 B1b 几何。对于 `px,py∈{0,1}`，每轴坐标为 `origin + 2*i + floor(i/2)`，`origin = min - phase`，枚举到该轴 `max+1`。以 `Build.validPlace`、主导矿、`minCoverage` 和矿簇内增量覆盖筛选站位。每相位用包含／跳过回溯枚举最多 `maxDrills` 台的组。回溯用「当前覆盖并集 + 剩余名额的最大可能新增覆盖」剪枝，每相位保留前 `8` 个不同钻头组。组排序为覆盖降序、钻头材料量升序、坐标序。全批最多展开 `65_536` 个选址节点。

Archipelago 验收先用隔离旧版回执的 `drills[]` 捕获七台基线锚点，并用新规划器对这七个足迹单独做固定组求解。该组的覆盖应仍为 `25/57`。再用同一快照跑正常相位枚举。七钻锚点只进入测试记录或 fixture，生产规划保持地图无关。固定组求解失败时保留该组覆盖及失败阶段，继续尝试其他组。

```text
world = snapshotOnArcThread()
reachablePorts = reverseReachablePorts(world, target, item, mergeToBelt)
best = null

for group in rankedGroups:
    if best exists and group.coverage < best.coverage:
        break

    for rootTrial in singlesThenDoubles(group):
        for order in [fewestPortsFirst, farthestFirst]:
            trial = reserveAllDrills(group)       // 每次从干净的组预留开始
            tree = collectToOneRoot(trial, rootTrial, order)
            if tree failed: continue

            trunk = dijkstra(rootTrial.root, reachablePorts, TRUNK, trial)
            if trunk failed: continue

            plan = compileAndValidate(group, tree, trunk, world)
            if plan feasible:
                best = min(best, plan, by -coverage, pairs, cost, coordinates)
            break                                // 此出口已取得完整候选

return best or preciseFailure
```

单根试排顺序固定如下。

1. **一个出口。** `root=q`，根方块为普通带，出料方向枚举所有朝向 `B` 外邻格的方向。入口须从该出口的 `p→q` 进入。按「钻头出口到 `p` 的距离总和、`q` 到最近目标端口距离、坐标、方向」排序，最多试 `16` 个。
2. **两个出口。** 枚举不同的 `q1,q2`。根可取其中一个出口，或取 `C\B` 中到两个出口曼哈顿距离均 `≤4` 的普通带格。用短普通带连接两出口与根，每条最多 `4` 步。两条带在根前占位互斥，根固定为一路尾进、一路侧进。按「两段收束总长度、单出口使用的排序字段、第二出口坐标」排序，最多试 `16` 组。两出口均须被实际钻头支路使用。出收束区后只有根能引出新主干。

### Stage 1 收集树

先预留根及出口到根的短带。钻头的全部合法输出邻格作为 Dijkstra 多源起点，带入钻头足迹边缘指向邻格的方向。第一轮按「合法出口数升序、距根降序、矿格覆盖降序、坐标」接钻；失败后清空本次试排，重试按「距根降序、合法出口数升序、矿格覆盖降序、坐标」接钻。

每次搜索的目标集合包括指定出口入口和已经证实通根的收集树普通带入口。搜索域为 `B` 加指定出口入口。接入成功后，将有序路段和占位写进本次试排，新增端口沿已证明的后缀登记为通根。`pathLatticeHops` 在接入时加上该后缀的晶格短跳数，合计最多 `1`。根以外的收集带禁止向现有主干或核心另开出口。

### Stage 2 单根主干

用既有世界快照构造方向图，给指定目标的合法接收面加虚拟终点，从终点沿反向边做 BFS。

- 普通带从已验证的入口进入，只沿其旋转方向出去。首版已有普通带只开放尾进复用端口。侧进仅开放给本批新建的普通 `conveyor`，用于 L 弯及同矿 T 汇流。对顶方向始终拒绝。读回瞬时满载不作为几何判据，侧进持续出矿另做流量 fixture。
- `junction` 的东向进料只能东向出，西、南、北同理。横竖路线在同格交叉时分别经过自己的端口。只有抵达目标的**该方向端口**进入可达集合。
- 既有桥仅通过实际 `sender.link == receiver.pos()` 且 `bridge.linkValid(senderTile, receiverTile)` 的边进入图。接收端出料按真实来桥方向和相邻接受关系解析。既有续路有歧义时，首版只选有明确合法后缀的端口。
- `mergeToBelt=false` 时，目标集合只含实际目标接收面。主干从根指定方向出发，后续新占位限定在 `B` 外，搜索遇到第一个最小代价的兼容可达入口即结束。已建后缀复用代价为 `0`。主干失败则试下一个根或相位，失败路线的占位和预算随试排一起丢弃。

## 3. Dijkstra 与桥准入

路径标签保存 `StateKey`、`g`、父标签、增量占位及增量材料。初始 `batchBridgesUsed` 取当前试排已预留的唯一桥对数。新增一对时两个桥数各加 `1`。复用后缀无需再次占位或扣材料。

```text
poll in order (g, batchBridgesUsed, y, x, inDir, insertionOrder)

if compatibleGoal and suffixChecksPass: return orderedPath

for successor in deterministicNeighbors:
    reject if revisits a physical tile on this path
    reject if its placement conflicts with trial occupancy
    reject if the added edge closes a directed cycle through the trial graph
    reject if cumulative material exceeds the remaining trial budget
    push if not dominated
```

支配只在相同 `StateKey` 下比较。已有标签须同时满足 `g≤新标签.g`、各材料用量 `≤`、已访问格和占位约束均是新标签的子集，才可淘汰新标签。占位子集比较包含方块、旋转、通道和桥端角色。仅按坐标和 `g` 去重会误删还能绕过预留区的路线。初始上限为收集搜索 `8_192`、主干搜索 `16_384`、整批 `262_144` 个有效出队标签。达到任一上限返回 `BUDGET_EXHAUSTED`，队列自然排空才返回 `UNREACHABLE`。

放置代价为普通带 `10`、合法侧向入带 `+4`、交叉器 `18`、桥对 `70+2×(跨度−2)`。新占用普通矿格 `+6`、高价值矿格 `+32`。按新增实体格记账，桥端包含在桥价中，每个端点的矿格罚分仍单独计一次。

### 精确谓词

`canStartBridgeHop` 返回用途或空。仅对接收端能合法出料的候选生成桥边。

```text
a = sender; b = receiver; d = dir(a,b); n = manhattan(a,b)

reject unless exactlyOne(a.x == b.x, a.y == b.y)
reject unless 2 <= n <= min(4, bridge.range)
reject unless all span tiles are inside the world and the stage search domain
reject unless bridge.positionsValid(a.x,a.y,b.x,b.y)
reject if prevWasBridge or batchBridgesUsed >= 8
reject unless endpointAvailable(a,d) and endpointAvailable(b,opposite(d))
reject if opposite(senderInputDir) == d
reject if receiverOutputDir == opposite(d)
reject unless sender has a legal feeder and receiver has a legal next port

if hasImpassableObstacle: return CROSS_OBSTACLE
if crossesUnupgradableLogistics: return CROSS_EXISTING_LOGISTICS
if savesHighValueOreTile: return PROTECT_ORE

if stage == COLLECTION
   and wholeSpanInLatticeZone
   and n <= min(3, bridge.range)
   and pathLatticeHops == 0
   and crossesDrillFootprintOrRequiredChannel:
    return LATTICE_SHORT_HOP

return empty
```

- `endpointAvailable(pos,rot)` 要求世界格为空、该格无组内钻头和物流预留、无同一路径其它占位、地面适合放端点，且 `Build.validPlace(bridge, team, x, y, rot)` 为真。计划图里发端和收端均为独占格。
- `hasImpassableObstacle` 检查跨度**中间格**。至少一格是阻断地面带的天然实心地形、深水，或覆盖该格的同队非物流建筑。临时单位占用、批次材料不足和候选钻头预留均不产生该用途。
- `crossesUnupgradableLogistics` 要求中间格确有方向正交的既有物流，并且从桥方向无法在该格使用独立的地面直通通道。普通带可按下面的升级规则安全换成交叉器时，此格不产生跨带桥资格。
- `highValueOre` 是本组未覆盖、且属于至少一个**当前合法、与整组足迹不重叠、可覆盖至少三格新增目标矿**的后续钻头站位的矿格。`savesHighValueOreTile` 要求一格中间高价值矿原本可合法铺普通带，而两端都不占高价值矿。保护判定仅用跨度内实际保住的格。
- `crossesDrillFootprintOrRequiredChannel` 要求中间格穿过本组预留钻头足迹，或正交跨过明确预留的晶格走廊。2×2 相位中，纵走廊列为 `originX+5*k+4`，只登记左右邻格都属于本组钻头足迹的格。横走廊同理。未登记的空地不产生短跳资格。
- 接收端落地后 `prevWasBridge=true`。只有**经过一格实际普通带的输出边**才清零。桥尾接邻格、交叉器和终点接入均不能清零。由此禁止贴邻续桥，以及只放一个交叉器便立刻起下一桥。

`junction` 升级只允许同队、原版普通带、原带正交于新通道、原进料只来自尾侧、原出料侧和下游继续兼容。新旧通道各自的入口及出口都必须成立。升级须通过 `Build.validPlace(junction,…)`，并以替换后的方向图复核原有连通。存在未确认侧进、其它支路、已占的新通道或原生放置拒绝时，保留原建筑，搜索绕行或合格单跳。

## 4. 编译、施工和回执

1. 逐段编译收集树和主干，生成按坐标唯一的 `Placement`。同格同方块同方向去重。交叉器允许两个独立通道共用一个实体。其余不兼容占位使整份候选失败。桥以 `(sender,receiver)` 去重，复核桥端独占、`pairs≤8` 和 `endpoints=2×pairs`。
2. 从每台钻头的**实际出料端**走图验证能到同一根，再验证根能到指定目标。从根以下仅存在一条新建主干。校验无有向环，并核对钻头覆盖并集、全部旋转和原生放置条件。检查新增桥收端周边是否存在其它可能接料的出口。存在分流歧义时，该候选退回求解。
3. 以去重后的新建实体逐项累加原生 `requirements`。交叉器升级按完整材料计，两个桥端各计一次，既有复用不计。提交前再读实际库存和世界占位，保持现有资源规则及前台队列保护。
4. 按逆拓扑顺序提交，从目标附近向上游建造，钻头最后。桥内部先建收端，再建发端。收端保持 `link == -1`。发端用 `Integer.valueOf(Point2.pack(receiverX, receiverY))` 配置，避免把绝对位置误传为相对 `Point2`。读回核对两端方块、队伍、发端 `link`、`bridge.linkValid` 和收端的 `-1`。远端仅确认入队时返回 `QUEUED`。现场异常沿用现有部分施工回执，并停止提交依赖失败路段的上游钻头。

## 5. 实施门槛

| 场景 | 必须检查 |
|---|---|
| 空地双排、错行核心入口 | `y=76/79` 两支合到一个根。主干允许 L 弯，`0` 桥。分别有料及同时供料时，两支均有持续输出。 |
| 既有带和 `junction` | 尾进复用成功、对顶拒绝。仅另一通道可达的交叉器入口拒绝汇入。安全升级后两流均直通，带侧进依赖的原路线拒绝升级。 |
| 桥资格及混排 | `带→桥→带→交叉器→带` 按序编译回读。空地短跳、第九对桥、贴邻续跳、通过后缀叠加第二个晶格短跳均被拒绝。 |
| 预算和诊断 | 钻位或最后占位不兼容记 `occupancyConflict`。几何及方向穷尽记 `noFeasibleRoute`。材料耗尽记 `insufficientBudget`。节点上限保留 `BUDGET_EXHAUSTED`，即使已有可提交的较低覆盖候选也须反映搜索截断。候选重试中的失败仅用于内部判断，最终诊断按钻头去重。 |
| 吞吐及 Archipelago | 记录每根的理论钻头合计产量与最窄带段容量。T 汇流有吞吐上限，达到容量附近须检查侧进是否饥饿。以 `(113,78)`、`maxDrills:8` 重放相同隔离快照，核对连到核心的建成覆盖 `≥25/57`、桥对 `≤8`、桥端 `≤16`，再读回队列和核心铅流入。 |
