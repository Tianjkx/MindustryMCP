# MCP 工具参考文档（84 个已注册工具）

> 类别：参考
> 阶段：现行
> 最后更新：2027-01-01
> 权威来源：[mcp-server/src/index.ts](../../mcp-server/src/index.ts)、[schemas/tool-profiles.json](../../schemas/tool-profiles.json)、[agent-runner/src/toolProfiles.ts](../../agent-runner/src/toolProfiles.ts)
> 验证脚本：[agent-runner/tests/toolProfiles.test.mjs](../../agent-runner/tests/toolProfiles.test.mjs)、[scripts/smoke-test.mjs](../../scripts/smoke-test.mjs)

本文完整列出 MindustryMCP 当前分支中的 **84 个已注册 MCP 工具**与 **2 个内置 MCP Prompts**。所有工具名、分组归属与关键参数均与 `mcp-server/src/index.ts` 及 `schemas/tool-profiles.json` 严格 1:1 对齐。

---

## 一、统计口径与互斥五集合

| 互斥集合 | 数量 | 默认是否向自治模型开放 | 所属 `categories` 三分表 | 说明 |
| --- | ---: | --- | --- | --- |
| `cheatTools` | 4 | 否（`allowCheatTools=false` 硬拒） | `set_god_mode` 计入 `atomic`；3 个 `god_*` 计入 `macro` | 上帝/调试工具，评测默认禁用 |
| `hostOnlyLifecycleTools` | 11 | 否（永远硬拒） | 全部计入 `atomic` | 宿主机进程生命周期、连接与切图/读档控制 |
| `atomicModelTools` | 38 | 是（`capture_viewport` 受视觉开关门禁） | 全部计入 `atomic` | 原始状态、基础读写、逻辑处理器、聊天、化身与客户端玩家控制 |
| `computedModelTools` | 20 | `computed` / `macro` 轨道开放 | 全部计入 `computed` | 只读聚合诊断、图谱分析、预检与求解计算 |
| `macroModelTools` | 11 | 仅 `macro` 轨道开放 | 全部计入 `macro` | 批量建造/拆除、自动布线/采矿、蓝图放置与 RTS 群控宏 |
| **合计** | **84** | — | **`atomic: 50` / `computed: 20` / `macro: 14`** | 五集合两两互斥且并集严格等于全部 84 个工具 |

---

## 二、累加式运行轨道与 `capture_viewport` 视觉开关

运行时授权唯一依据为 `schemas/tool-profiles.json` 中的 `profiles`（累加式轨道，**不含** `hostOnlyLifecycleTools` 与 `cheatTools`；旧枚举 `hybrid` 已被拒绝）：

| 运行轨道 | 组成 | `enableVision=false` 可用数 | `enableVision=true` 可用数 | 典型用途 |
| --- | --- | ---: | ---: | --- |
| `atomic`（默认） | `atomicModelTools` | 37 | 38 | 最严格原子能力评测基准 |
| `computed` | `atomicModelTools` ∪ `computedModelTools` | 57 | 58 | 放行只读聚合推导与计算规划，禁用建造/指挥宏 |
| `macro` | `atomicModelTools` ∪ `computedModelTools` ∪ `macroModelTools` | 68 | 69 | 放行全部非作弊、非宿主控制模型工具 |

拦截原因码（见 `agent-runner/src/toolProfiles.ts`）：

- **`HOST_ONLY_LIFECYCLE_TOOL`**：11 个 `hostOnlyLifecycleTools` 在所有轨道下永远拒绝，不受 `enableVision` 或 `allowCheatTools` 影响。
- **`CHEAT_TOOL_FORBIDDEN`**：4 个 `cheatTools` 在 `allowCheatTools=false`（默认）时一律硬拒；仅在显式 `allowCheatTools=true` 时放行。
- **`VISION_DISABLED`**：`capture_viewport` 是唯一的 `visionGatedTools` 成员；当 `enableVision=false` 时拒绝调用。多模态评测须显式开启 `enableVision=true`。
- **`OUT_OF_PROFILE` / `INVALID_TOOL_NAME`**：超出当前轨道的工具或空工具名一律拒绝。

---

## 三、`bridgeSession` 会话信封说明

凡通过 `bridgeClient.callWithEnvelope(...)` 调用 Java Bridge 插件的工具，MCP Server 会通过 `attachBridgeSession` 在返回的 JSON 顶层附加 `bridgeSession` 字段（仅当返回值是普通 JSON 对象、非数组且不含同名属性时附加）。字段定义见 [mcp-server/src/bridgeClient.ts](../../mcp-server/src/bridgeClient.ts)：

```json
{
  "bridgeSession": {
    "worldSessionId": "<当前世界会话唯一标识>",
    "tick": 1234,
    "sectorId": 64,
    "timestamp": "2026-12-28T00:00:00.000Z"
  }
}
```

- **成功响应**：用于检测切图/读档引起的世界会话漂移（`worldSessionId` 变更即代表新世界会话，旧会话事件与操作缓存不可混用）。
- **错误响应**：返回 `{ "ok": false, "error": "...", "bridgeSession"?: ... }`，且 `isError: true`；当底层抛出 `BridgeRpcError` 且携带 `session` 时同样回传 `bridgeSession`。
- **信封取值口径**：
  - **`总是`**：直连 Bridge 的工具，正常/带会话错误响应均包含 `bridgeSession`。
  - **`按条件`**：仅 `search_schematic_library` 在传入 `onlyAffordable=true` 或 `onlyUnlocked=true` 并成功向 Bridge 发起 `get_resources` / `get_tech_tree` 查询时附带 `bridgeSession`；纯本地检索时无此字段。
  - **`无`**：纯宿主机进程管理工具与纯 TypeScript 计算工具，不经过 Bridge。

---

## 四、工具完整清单（按 5 个互斥集合分组）

### 4.1 `cheatTools`（4 个）

> 上帝/调试专用，默认 `godMode=false` 且在 `allowCheatTools=false` 时硬拒；任何开启 `godMode=true` 的评测运行均视为受污染（`GOD_MODE_CONTAMINATED`）。

| 工具名 | 核心用途 | 关键参数 | 读写/副作用 | 位置/约束 | `bridgeSession` |
| --- | --- | --- | --- | --- | --- |
| `set_god_mode` | 显式切换双模式权限（默认 `false` 拟真，`true` 解锁 `god_*` 工具） | `enabled` (`boolean`, 必填) | 写状态 / 权限切换 | Bridge / 作弊开关 | 总是 |
| `god_skip_wave` | 立即跳过当前波次倒计时并触发下一波 | 无 | 写世界 / 强制跳波 | Bridge / 需 `godMode` | 总是 |
| `god_spawn_unit` | 在指定坐标刷出单位（用于抗压测试或沙盒调试） | `unitType` (`string`, 必填), `count` (`int 1..30`, 默认 `1`), `x`/`y` (`int`, 必填), `team` (`string`, 可选) | 写世界 / 刷单位 | Bridge / 需 `godMode` | 总是 |
| `god_set_items` | 直接设定指定阵营核心某种物品数量 | `item` (`string`, 必填), `amount` (`int >=0`, 必填), `team` (`string`, 可选) | 写世界 / 改库存 | Bridge / 需 `godMode` | 总是 |

### 4.2 `hostOnlyLifecycleTools`（11 个）

> 宿主机进程生命周期、Bridge 握手、切图/读档与客户端联机连接工具；**永远**对自治模型硬拒（`HOST_ONLY_LIFECYCLE_TOOL`），仅由宿主机或测试脚本调用。

| 工具名 | 核心用途 | 关键参数 | 读写/副作用 | 位置/约束 | `bridgeSession` |
| --- | --- | --- | --- | --- | --- |
| `launch_server` | 启动纯净隔离的官方 `server-release.jar` 无头服务端并自动部署 Bridge 插件 | `godMode` (`boolean`, 可选, 默认 `false`) | 宿主进程 / 启动服务端 | 纯宿主机 / 隔离 `runtime/` | 无 |
| `launch_client` | 启动纯净隔离的官方 `Mindustry.jar` 桌面客户端（独立 `APPDATA`） | `godMode` (`boolean`, 可选, 默认 `false`) | 宿主进程 / 启动客户端 | 纯宿主机 / 隔离 `runtime/` | 无 |
| `stop_runtime` | 停止由本 MCP 启动的隔离服务端/客户端进程并断开 Bridge | `target` (`"server"\|"client"\|"all"`, 默认 `"all"`) | 宿主进程 / 停止进程 | 纯宿主机 | 无 |
| `get_runtime_logs` | 查看受控隔离服务端或客户端的最近日志输出 | `target` (`"server"\|"client"`, 默认 `"server"`) | 只读（宿主机缓冲） | 纯宿主机 | 无 |
| `ping_bridge` | 检查与 Bridge 插件的连接、版本、是否 headless、`godMode` 与已注册方法列表 | 无 | 只读 | Bridge | 总是 |
| `load_map` | 加载指定地图并开局（服务端模式自动打开联机端口） | `mapName` (`string`, 必填), `mode` (`"survival"\|"attack"\|"sandbox"\|"pvp"\|"editor"`, 默认 `"survival"`) | 写状态 / 切换世界会话 | Bridge | 总是 |
| `play_sector` | 在隔离客户端进入指定战役扇区（异步加载，须轮询 `get_game_state`） | `name` (`string`, 默认 `"groundZero"`), `resetSave` (`boolean`, 可选) | 写状态 / 切换世界会话与存档 | Bridge / 客户端模式 | 总是 |
| `load_save` | 从隔离 `saves/` 加载指定存档槽位并恢复运行（含主/备文件来源与扇区冲突检查） | `slot` (`string`, 必填) | 写状态 / 切换世界会话 | Bridge | 总是 |
| `join_server` | 让隔离客户端作为普通玩家加入任意 Mindustry 服务器（目标无需 Mod） | `host` (`string`, 必填), `port` (`int 1..65535`, 默认 `6567`), `name` (`string`, 可选) | 副作用 / 网络连接 | Bridge / 客户端模式 | 总是 |
| `leave_server` | 断开当前多人服务器连接 | 无 | 副作用 / 断开连接 | Bridge / 客户端模式 | 总是 |
| `set_player_name` | 设置隔离客户端独立账号的玩家昵称 | `name` (`string 1..32`, 必填) | 写配置 | Bridge / 客户端模式 | 总是 |

### 4.3 `atomicModelTools`（38 个）

> `atomic`（默认）运行轨道直接包含以下 38 个工具；其中 `capture_viewport` 受 `enableVision` 视觉开关门禁。

| 工具名 | 核心用途 | 关键参数 | 读写/副作用 | 位置/约束 | `bridgeSession` |
| --- | --- | --- | --- | --- | --- |
| `get_status` | 获取游戏状态摘要（模式、地图、波次、倒计时、敌军数、核心血量与位置、`godMode`） | 无 | 只读 | Bridge | 总是 |
| `get_resources` | 获取指定阵营核心共享库存、容量上限及非零资源占比 | `team` (`string`, 可选) | 只读 | Bridge | 总是 |
| `list_maps` | 列出隔离实例中的所有可用地图（尺寸、作者、模式兼容性） | `filter` (`"all"\|"default"\|"custom"`, 默认 `"all"`) | 只读 | Bridge | 总是 |
| `list_sectors` | 列出所有预设战役扇区（行星、难度、`captureWave`、占领/存档状态） | `planet` (`string`, 可选) | 只读 | Bridge | 总是 |
| `research_tech` | 拟真研究解锁科技树节点（校验前置与扣除核心材料差额；`godMode` 下可跳过） | `name` (`string`, 必填) | 写状态 / 扣资源解锁 | Bridge | 总是 |
| `dismiss_hints` | 清空并隐藏原版新手教学提示框 | 无 | 写 UI | Bridge / 客户端模式 | 总是 |
| `set_paused` | 暂停或继续当前对局 | `paused` (`boolean`, 必填) | 写状态 | Bridge | 总是 |
| `get_server_info` | 获取运行环境详情（数据目录、Mod 目录、已加载 Mod、端口、在线玩家） | 无 | 只读 | Bridge | 总是 |
| `get_event_history` | 读取当前世界会话的近期建造/拆除/摧毁/波次/研究事件（切图后旧记录清空） | `sinceSeq` (`int >=0`, 可选), `eventType` (`string`, 可选), `limit` (`int 1..200`, 可选) | 只读 | Bridge | 总是 |
| `get_operation` | 按 `operationId` 查询动作最新状态、验收结果与失败原因 | `operationId` (`string`, 必填) | 只读 | Bridge | 总是 |
| `list_operations` | 按数量、世界会话或状态筛选近期动作记录 | `limit` (`int >=0`, 可选), `worldSessionId` (`string`, 可选), `status` (`string`, 可选) | 只读 | Bridge | 总是 |
| `get_content_info` | 查询原版百科数据（方块、单位、物品、液体属性） | `kind` (`"block"\|"unit"\|"item"\|"liquid"`, 默认 `"block"`), `name`/`category` (`string`, 可选), `includeAll` (`boolean`, 可选), `limit` (`int 1..200`, 可选) | 只读 | Bridge | 总是 |
| `place_block` | 放置单个方块（拟真校验并扣材料，通过 `Call.constructFinish` 同步联机） | `block` (`string`, 必填), `x`/`y` (`int`, 必填), `rotation` (`int 0..3`, 默认 `0`), `team` (`string`, 可选), `skipValidation` (`boolean`, 仅 `godMode`) | 写世界 / 扣材料 | Bridge | 总是 |
| `configure_block` | 配置已有建筑（分拣器、装卸器、液体源、消息板等） | `x`/`y` (`int`, 必填), `value` (`string`, 必填；如 `item:<名>`/`liquid:<名>`/`int:`/`bool:`/`str:`/`clear`) | 写世界 | Bridge | 总是 |
| `write_logic` | 向逻辑处理器写入 `mlog` 源码（自动汇编检查指令上限并同步） | `x`/`y` (`int`, 必填), `code` (`string`, 必填) | 写世界 | Bridge | 总是 |
| `read_logic` | 读取逻辑处理器当前的 `mlog` 源码与已绑定链接列表 | `x`/`y` (`int`, 必填) | 只读 | Bridge | 总是 |
| `link_logic` | 将目标建筑链接到逻辑处理器（校验阵营与作用范围并同步） | `x`/`y`/`targetX`/`targetY` (`int`, 必填), `linkName` (`string`, 可选) | 写世界 | Bridge | 总是 |
| `send_chat` | 在联机服务器内广播聊天消息 | `message` (`string`, 必填), `sender` (`string`, 可选, 默认 `"AI"`) | 副作用 / 广播消息 | Bridge | 总是 |
| `get_chat_history` | 读取聊天历史和增量游标 | `limit`, `afterSeq`, `worldSessionId`, `includeSystem` | 只读 | Bridge | 总是 |
| `wait_for_chat` | 当前回合等待聊天 | `afterSeq`, `worldSessionId`, `timeoutMs`, `excludeSelf`, `includeSystem`, `limit` | 只读 | Bridge | 返回业务字段 `worldSessionId` |
| `wait_ticks` | 非阻塞等待指定游戏 tick（60 ticks ≈ 1 秒，服务端超时 60s） | `ticks` (`int 1..1800`, 默认 `60`) | 只读 / 等待推进 | Bridge | 总是 |
| `avatar_spawn` | 生成并绑定代表 AI 的虚拟化身飞船（拟真默认匹配核心机体） | `unitType` (`string`, 可选) | 写世界 / 生成化身 | Bridge | 总是 |
| `avatar_status` | 查看 AI 虚拟化身的坐标、血量、手持物品、采矿与任务模式 | 无 | 只读 | Bridge | 总是 |
| `avatar_move` | 指挥 AI 虚拟化身飞往指定地图坐标 | `x`/`y` (`int`, 必填) | 写世界 / 移动控制 | Bridge | 总是 |
| `avatar_command` | 给 AI 虚拟化身下达 v8 `UnitCommand` 指令及可选目标坐标 | `command` (`"move"\|"repair"\|"rebuild"\|"assist"\|"mine"`, 默认 `"move"`), `x`/`y` (`int`, 可选) | 写世界 / 指令控制 | Bridge | 总是 |
| `avatar_despawn` | 移除当前绑定的 AI 虚拟化身飞船 | 无 | 写世界 / 移除化身 | Bridge | 总是 |
| `list_schematics` | 列出隔离目录中已有的 Mindustry 蓝图（尺寸、方块数与材料需求） | `query` (`string`, 可选) | 只读 | Bridge | 总是 |
| `save_game` | 将当前对局保存到隔离 `saves/` 下的指定槽位 | `slot` (`string`, 默认 `"mcp-checkpoint"`) | 写文件 / 隔离存档 | Bridge | 总是 |
| `list_saves` | 列出隔离 `saves/` 中全部存档槽位及大小与有效性 | 无 | 只读 | Bridge | 总是 |
| `capture_viewport` | 截取当前隔离客户端窗口画面为 PNG 并可选返回 Base64 图片块 | `outputPath` (`string`, 可选), `returnImage` (`boolean`, 默认 `true`) | 只读 / 写截图文件 | Bridge / 仅客户端 / **视觉门禁** | 总是 |
| `camera_look_at` | 将隔离客户端摄像机中心移动到指定地图坐标 | `x`/`y` (`int`, 必填) | 写视图 | Bridge / 仅客户端 | 总是 |
| `player_status` | 查看隔离客户端 AI 独立玩家账号状态（昵称、联机、坐标、血量、队列等） | 无 | 只读 | Bridge / 客户端模式 | 总是 |
| `player_move` | 自动驾驶 AI 玩家飞船飞往目标地图坐标 | `x`/`y` (`int`, 必填) | 写动作 / 客户端移动 | Bridge / 客户端模式 | 总是 |
| `player_stop` | 停止 AI 玩家当前自动驾驶移动、采矿与射击 | 无 | 写动作 / 停止控制 | Bridge / 客户端模式 | 总是 |
| `get_build_plans` | 查看 AI 玩家当前的真实建造/拆除队列（`BuildPlan`） | 无 | 只读 | Bridge / 客户端模式 | 总是 |
| `player_transfer_items` | 让 AI 玩家向目标建筑存入全部物品或提取指定物品 | `x`/`y` (`int`, 必填), `mode` (`"deposit"\|"withdraw"`, 默认 `"deposit"`), `item` (`string`, 可选), `amount` (`int >=1`, 可选) | 写世界 / 物品转移 | Bridge / 客户端模式 | 总是 |
| `player_shoot_at` | 控制 AI 玩家瞄准指定地图坐标开火或停火 | `x`/`y` (`int`, 可选), `enabled` (`boolean`, 默认 `true`) | 写动作 / 开火控制 | Bridge / 客户端模式 | 总是 |
| `command_factory` | 设置单位工厂或重构厂的集结点坐标与出厂默认指令 | `x`/`y`/`targetX`/`targetY` (`int`, 必填), `command` (`"move"\|"repair"\|"rebuild"\|"assist"\|"mine"`, 可选) | 写世界 / 设置集结点 | Bridge | 总是 |

聊天游标以 `worldSessionId` 和全局递增 `seq` 配对。`get_chat_history` 返回 `nextSeq`、`oldestSeq`、`cursorExpired`、`sessionChanged` 及消息的 `isSelf`、`identityVerified`、`senderUuid`；切房或游标过期时先重新获取基线。传 `afterSeq` 时按顺序返回消息，`nextSeq` 为已处理位置。

`wait_for_chat` 默认等待 15000ms，范围 0–30000ms；每 300ms 查询一次，单次查询最多 2500ms。`excludeSelf` 默认 true，只排除已验证的自身消息，身份未知消息仍可见；`includeSystem` 默认 false，`limit` 默认 30、范围 1–100。切房、游标过期、匹配消息、超时或取消会结束等待；已取得会话和游标后的等待超时返回 `timedOut: true`。首次查询尚未取得会话与游标即超时时返回传输超时错误，不构造空消息结果。`timeoutMs=0` 执行一次查询，单次查询仍最多等待 2500ms。该工具仅以带 `seq` 的聊天事件触发；客户端 `chatLogLines` 中无序号的服务器广播不会触发增量等待，`includeSystem=true` 也不会改变这一点。同进程仅允许一个等待，重叠调用返回 `WAIT_ALREADY_ACTIVE`。等待仅存在于当前工具调用，无法自动唤醒已结束回合。

### 4.4 `computedModelTools`（20 个）

> 全部为**只读**聚合分析、诊断、图谱、预检或确定性求解工具；在 `computed` 与 `macro` 轨道开放。

| 工具名 | 核心用途 | 关键参数 | 读写/副作用 | 位置/约束 | `bridgeSession` |
| --- | --- | --- | --- | --- | --- |
| `get_game_state` | 获取详细对局状态（含 `rules`、各阵营计数及未来 4 波敌军预报） | 无 | 只读 | Bridge | 总是 |
| `get_tech_tree` | 查询战役科技树节点（父节点、解锁状态、材料差额与可研究性） | `planet` (`string`, 可选), `status` (`"all"\|"unlocked"\|"available"\|"locked"`, 默认 `"all"`), `query` (`string`, 可选), `limit` (`int 1..200`, 可选) | 只读 | Bridge | 总是 |
| `inspect_logistics` | 全图物流与产线自检（钻头悬空、传送带断头/对顶、炮台 0 弹药、工厂缺电等） | `team` (`string`, 可选), `limit` (`int 10..200`, 可选) | 只读 | Bridge | 总是 |
| `search_schematic_library` | 检索本地 `schematics-library/catalog.json` 并可选过滤可负担/已解锁蓝图（缺库见兼容文档） | `category`/`query` (`string`, 可选), `maxWidth`/`maxHeight` (`int >=1`, 可选), `onlyAffordable`/`onlyUnlocked` (`boolean`, 可选), `limit` (`int 1..50`, 默认 `15`) | 只读 | MCP 本地文件系统（可选调 Bridge） | 按条件 |
| `get_map_overview` | 低 Token 地图全局概览（降采样 ASCII 地形、核心/刷怪点、矿脉 BFS 聚类） | `maxAsciiSize` (`int 16..64`, 默认 `48`), `minClusterSize` (`int 1..50`, 默认 `4`), `maxClustersPerOre` (`int 1..20`, 默认 `5`) | 只读 | Bridge | 总是 |
| `query_area` | 查询矩形区域（最大 40×40）的 1:1 ASCII 网格、建筑列表与矿脉/地形汇总 | `x`/`y` (`int`, 必填), `width`/`height` (`int 1..40`, 默认 `16`), `detailLevel` (`"summary"\|"full"`, 默认 `"summary"`) | 只读 | Bridge | 总是 |
| `get_buildings` | 按阵营、方块名、分类或矩形范围筛选建筑并返回聚合计数与明细（使用 `TeamData.buildings`） | `team`/`blockName`/`category` (`string`, 可选), `includeItems` (`boolean`, 可选), `x`/`y`/`width`/`height` (`int`, 可选), `limit` (`int 1..300`, 可选) | 只读 | Bridge | 总是 |
| `get_units` | 筛选场上单位（`all`/`ally`/`enemy`/指定阵营），返回聚合计数与详情 | `team`/`unitType` (`string`, 可选), `limit` (`int 1..300`, 可选) | 只读 | Bridge | 总是 |
| `get_threats` | 生存塔防威胁态势分析（存活敌军、最近 8 个威胁、刷怪点方位、未来 N 波预告与电网收支） | `futureWaves` (`int 1..15`, 默认 `5`) | 只读 | Bridge | 总是 |
| `inspect_power_network` | 检查指定阵营独立电网连通组件、供需与成员建筑 | `team` (`string`, 可选), `memberLimit` (`int 1..200`, 可选) | 只读 | Bridge | 总是 |
| `get_factories` | 读取工厂/钻头/生产建筑状态与本地玩家未完工建造队列摘要 | 无 | 只读 | Bridge | 总是 |
| `get_defense_status` | 读取指定阵营炮台弹药、墙体与逐电网防御供电摘要 | `team` (`string`, 可选), `memberLimit` (`int 1..200`, 可选) | 只读 | Bridge | 总是 |
| `get_production_stats` | 读取当前世界会话的生产速率窗口、核心库存净变化与覆盖情况（不可用时如实标 `unavailable`） | `windowTicks` (`int`, 可选) | 只读 | Bridge | 总是 |
| `get_production_chain` | 查询原版资源分类、直接配方、用途反查、最低钻头等级与上游二分依赖图（标注 `planetScope`） | `name` (`string`, 必填), `kind` (`"item"\|"liquid"\|"unit"`, 可选), `planet` (`"serpulo"\|"erekir"\|"all"`, 默认 `"all"`), `maxDepth` (`int 0..16`, 默认 `8`), `maxNodes` (`int 1..512`, 默认 `256`) | 只读 | Bridge | 总是 |
| `can_place` | 单方块建造前合法性预检（地形/禁令/拟真核心库存缺口 `missingItems`） | `block` (`string`, 必填), `x`/`y` (`int`, 必填), `rotation` (`int 0..3`, 默认 `0`), `team` (`string`, 可选) | 只读 | Bridge | 总是 |
| `compute_production_demand` | 显式配方单目标求解或多目标共享原料联算，详见 4.4.1 | 必填 `targetResourceId` (`item:`/`liquid:`)、`targetPerSecond` (正数)、`recipes` (数组)。可选 `balance` (布尔，true 使用联算预算)、`additionalTargets` (1～7 项)、`maxDepth` (单目标 0..64 默认 16，联算 0..4 默认 4)、`maxBranches` (单目标 1..512 默认 64，联算 1..8 默认 8) | 只读（纯计算） | 纯 TS（`mcp-server/src/cmp/productionDemand.ts`） | 无 |
| `evaluate_drill_layouts` | 矿簇多方案钻头覆盖率评估器（回溯密铺、桥阵晶格、梳状走廊、贪心），只算不建 | `x`/`y` (`int`, 必填), `drill` (`string`, 必填), `item` (`string`, 可选), `maxRadius` (`int 1..24`, 默认 `8`), `team` (`string`, 可选), `maxCandidates` (`int 1..16`, 默认 `6`), `maxDrills` (`int 1..64`, 默认 `24`), `strategy` (`"all"\|"max-coverage-backtracking"\|"bridge-lattice-2x2"\|"comb-sandwich"\|"comb-single"\|"greedy-dense"`, 可选) | 只读（纯计算） | Bridge（`ComputedHandlers`） | 总是 |
| `preflight_blueprint` | 建筑与蓝图全项合法性预检（地形/禁令/科技/组内重叠/倍率缩放材料缺口），只算不建 | `team` (`string`, 可选), `ignoreUnits` (`boolean`, 可选), `base64` (`string`, 可选), `anchorX`/`anchorY` (兼容 `x`/`y`), `rotation` (`int 0..3`, 默认 `0`), `placements` (`array`, 可选) | 只读（纯计算） | Bridge（`ComputedHandlers`） | 总是 |
| `analyze_logistics_route` | 物流 A* 寻路与桥道容量分析器，显式返回 `dryRun=true, modifiesWorld=false` | `x1`/`y1`/`x2`/`y2` (`int`, 必填), `team` (`string`, 可选), `belt` (默认 `"conveyor"`), `junction` (默认 `"junction"`), `bridge` (`string`, 可选), `allowJunctions`/`allowBridges`/`mergeGoal` (`boolean`, 可选), `maxNodes` (`int 1..200000`, 默认 `2000`) | 只读（纯计算） | Bridge（`ComputedHandlers`） | 总是 |
| `predict_defense_wave` | 敌军流场路径预测与波次预报器，返回来源标签 `vanilla-pathfinder-flowfield` / `straight-line-air` / `rules-spawns-projection` | `waveTeam`/`defenderTeam` (`string`, 可选), `upcomingWaves` (`int 1..10`, 默认 `5`), `maxSteps` (`int 1..2048`, 默认 `512`) | 只读（纯计算） | Bridge（`ComputedHandlers`） | 总是 |

#### 4.4.1 `compute_production_demand` 单目标与联算

此工具仅在 `computed`、`macro` 轨道开放，不连接 Bridge。未请求配平且省略 `additionalTargets` 时沿用单目标返回，读取 `branches[].root`，没有 `mode` 字段。联算前先用 `tools/list` 确认有该参数，再用 `tools/call` 调用。解析返回的 text JSON，必须确认 `mode === "multi"`。旧端可能忽略附加参数。

- 主目标固定为 `primary`，再按顺序追加 1～7 个仅含 `id`、`resourceId`、`targetPerSecond` 的对象。编号为 1～64 个 ASCII 字母、数字、下划线或短横线，区分大小写，全组唯一。所有目标使用 `item:` 或 `liquid:` 加非空无空白名称和有限正速率。可用不同编号为同种原料预留额外消耗，已计入配方的部分不要重复预留。
- 联算的 `maxDepth` 为上游递归深度，范围 0～4，默认 4。`maxBranches` 同时限制每个目标的候选数和组合数，范围 1～8，默认 8。最多 64 条配方，每条输入、输出各最多 4 项。标识与名称最多 128 个 UTF-16 码元。校验后投影输入的紧凑 UTF-8 JSON 最多 64 KiB，按两空格缩进的 UTF-8 响应最多 2 MiB。超限报错，请缩小请求，工具不会自行裁掉目标或截断 JSON。
- 配方投影含 `id`、可选 `producer`、`craftTimeSeconds`、可选 `status`、`inputs` 和 `outputs`。数量含 `resourceId`、`type`、`value`、`basis` 和可选 `outputMode`。下例已选定两厂工况并计入全部列出的消耗。公开投影不含 `optional`、`conditions`、`probability`。调用者先决定是否纳入可选消耗，传 `optional: true` 也不会免除或标记它。条件未核实须显式传 `status: "conditional"`，概率或互斥产物保留 `outputMode` 的 `probabilistic` 或 `exclusive`。

以下 JSON 各自可直接作为工具的 `arguments`。删除第一例的整个 `additionalTargets` 字段即可验证旧调用。

**T2 · 石墨和硅两厂**

```json
{
  "targetResourceId": "item:graphite",
  "targetPerSecond": 0.6,
  "recipes": [
    {"id":"press","craftTimeSeconds":1.5,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":2,"basis":"perCraft"}],"outputs":[{"resourceId":"item:graphite","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"smelter","craftTimeSeconds":0.6666666666666666,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":1,"basis":"perCraft"},{"resourceId":"item:sand","type":"item","value":2,"basis":"perCraft"},{"resourceId":"power:electricity","type":"power","value":30,"basis":"perSecond"}],"outputs":[{"resourceId":"item:silicon","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]}
  ],
  "additionalTargets": [
    {"id":"silicon","resourceId":"item:silicon","targetPerSecond":1.2}
  ]
}
```

**T2 · 两厂加两笔独立预留**

```json
{
  "targetResourceId": "item:graphite",
  "targetPerSecond": 0.6,
  "recipes": [
    {"id":"press","craftTimeSeconds":1.5,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":2,"basis":"perCraft"}],"outputs":[{"resourceId":"item:graphite","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"smelter","craftTimeSeconds":0.6666666666666666,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":1,"basis":"perCraft"},{"resourceId":"item:sand","type":"item","value":2,"basis":"perCraft"},{"resourceId":"power:electricity","type":"power","value":30,"basis":"perSecond"}],"outputs":[{"resourceId":"item:silicon","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]}
  ],
  "additionalTargets": [
    {"id":"silicon","resourceId":"item:silicon","targetPerSecond":1.2},
    {"id":"gen1","resourceId":"item:coal","targetPerSecond":0.5},
    {"id":"gen2","resourceId":"item:coal","targetPerSecond":0.5}
  ]
}
```

**T4 · 故意重复 gen1，预期工具报错**

```json
{
  "targetResourceId": "item:graphite",
  "targetPerSecond": 0.6,
  "recipes": [],
  "additionalTargets": [
    {"id":"gen1","resourceId":"item:coal","targetPerSecond":0.5},
    {"id":"gen1","resourceId":"item:coal","targetPerSecond":0.5}
  ]
}
```

**判读结果**

逐个看 `branches[]`。各厂按整数设备满载计消耗，同一组合先合并共享物料再对上游取整。读取 `resources[]` 的 `targetIds`、`requiredPerSecond`、`factoryCount`（理论台数）、`ceilCount`（整数台数）、`producedPerSecond`、`status` 和 `reasonCodes`。电力和热量另见 `utilities`。`roots` 用于追溯，不能把独立台数相加，也不能跨组合累加。不同资源间不抵扣联产副产物，分资源台数不能当成去重后的实建总数。

两厂各需 1 台。第一例煤需求为 2 ÷ 1.5 + 1 ÷ (40/60) = 17/6 件/秒，来源为 `primary`、`silicon`。第二例再加 `gen1`、`gen2` 各 0.5 件/秒，合计 23/6。两例沙均为 3 件/秒，电力均为 30 单位/秒。缺煤沙生产配方时总状态为 `unknown`，保留已知需求和 `UNKNOWN_PRODUCER`，上游台数为 `null`。工具不推算发电燃料，也不验证地图可建性、实际供电、运输或达产。

- 同时检查 `targets`、各组合与全局的状态，以及组合和全局的 `issues`。合法预算内的展开截断保留 `DEPTH_LIMIT_REACHED` 或 `BRANCH_LIMIT_REACHED`。后者对应 `branchLimitReached: true`，按资源区分单目标裁剪与 `multi-target` 组合裁剪。缺证、条件、共享配方冲突、循环和截断只能用于诊断。
- 任一组合中若 `UNKNOWN_RATE` 或 `INVALID_RESOURCE_TYPE` 涉及仍有正需求或正台数的物料，或无法识别非零或未知消耗的物品、液体，整次返回 `MULTI_INCOMPLETE_DEMAND`，避免把部分已知量当成总量。按 `resourceId`、`targetIds` 和 `path` 补齐消耗证据或缩小请求后重试。数值溢出、正需求与正产率算出零台等异常优先报 `MULTI_NUMERIC_RANGE`。两类均返回 `isError: true` 和以原因码开头的 JSON `error`，不发布部分组合。第三例为重复编号错误，同一连接可立即重试第一例。

##### 4.4.1.1 满载配平与紧缺时的目标用量对照

**先看满载配置。** 在已选配方和单台产率固定时，末端用目标产量除以单台产率，再向上取整，每层合并同种需求，再算支撑下游满载的最少整数台数。只有资源紧张时才参考按目标产量连续折算的用量。工具不自动切换方案，不判定库存、成本或实际供给，也不在不同路线间寻找全局最优。

1. 在 MCP 客户端中以隔离构建的项目根目录为工作目录，用 `node mcp-server/dist/index.js` 启动 stdio 服务。通过 MCP 客户端的 `tools/list` 确认 `inputSchema.properties.balance.type` 为 `boolean`。旧端可能静默忽略未知参数。
2. 用 `tools/call` 调用 `compute_production_demand`，把下方任一 JSON 作为 `arguments`。`balance` 仅接受布尔值。省略或传 `false` 沿用旧结果且不占预算。`true` 计入 64 KiB，单目标也走联算，适用上文所有联算上限，含新增字段的完整响应仍限 2 MiB。单目标省略 `additionalTargets`，显式空数组会被拒绝。
3. 确认没有 `isError`，解析 text JSON 并核实 `mode="multi"`、`balancePolicy="fullLoad"`。同时检查原状态和 `issues`，每个组合都应有 `balance.status`、`reasons`、`rows`。缺少标记或明细结构时不能采用配平结果。

| 组合的 balance.status | 如何使用 |
|---|---|
| `complete` | 已选确定性配方均已验证，原因列表为空。仅表示配方数据足够推算。 |
| `external` | 只有 `UNKNOWN_PRODUCER`。保留原 `unknown`，外供行只列来源和两种需求，所有依赖单台产率的值均为 `null`。 |
| `unavailable` | `rows=[]`。按 `reasons` 核查截断、环、条件、未验证、未知电热、概率或互斥产出、共享路线冲突等。一个配方承担多个所需产物时报告 `SHARED_OUTPUT_UNSUPPORTED`，不抵扣副产物。分支或组合超限会停发所有组合的明细。 |

逐组合按 `resourceId`、`targetIds` 读行，顺序与 `resources` 一致。速率单位为件/秒或液体单位/秒，单台产率 p 见 `resources[].outputPerFactoryPerSecond`。不要跨资源或组合加总台数和余量。

| 口径 | 行字段与读法 |
|---|---|
| 常规满载 | `fullLoadRequiredPerSecond` 为 D，`fullLoadCount` 为 N，沿用原需求与整数台数。`fullLoadCapacityPerSecond` 为 C=N×p，`fullLoadSparePerSecond` 为 C−D，`fullLoadUtilization` 为 D/C。余量表示供应能力，不能据此推断实际浪费或持续满转。 |
| 紧缺对照 | `targetRequiredPerSecond` 为 T，只按 T/p 倍单台消耗传给上游。`targetCount` 为 M=⌈T/p⌉，`targetSparePerSecond` 为 M×p−T，`fullLoadShortfallAtTargetCountPerSecond` 为 max(0, D−M×p)，表示用 M 台支撑满载时的理论缺口。 |

两种口径都完整计入显式预留。不得按利用率削减发电燃料或 `utilities` 中的电热峰值。配方必须显式标为 `verified`，工况和可选消耗按上文公开投影处理。未知工况标为 `conditional`。缺证触发原整账错误时仍须补齐证据，极小量下溢、容量矛盾或旧取整容差导致少配时整次报 `MULTI_NUMERIC_RANGE`。

**P2 · 外供煤沙，保留两笔燃料**

```json
{
  "balance": true,
  "targetResourceId": "item:graphite",
  "targetPerSecond": 0.6,
  "recipes": [
    {"id":"press","craftTimeSeconds":1.5,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":2,"basis":"perCraft"}],"outputs":[{"resourceId":"item:graphite","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"smelter","craftTimeSeconds":0.6666666666666666,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":1,"basis":"perCraft"},{"resourceId":"item:sand","type":"item","value":2,"basis":"perCraft"},{"resourceId":"power:electricity","type":"power","value":30,"basis":"perSecond"}],"outputs":[{"resourceId":"item:silicon","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]}
  ],
  "additionalTargets": [
    {"id":"silicon","resourceId":"item:silicon","targetPerSecond":1.2},
    {"id":"gen1","resourceId":"item:coal","targetPerSecond":0.5},
    {"id":"gen2","resourceId":"item:coal","targetPerSecond":0.5}
  ]
}
```

两厂各 1 台，硅炉利用率 0.8，电力 30。煤、沙均为外供，满载分别要 23/6、3，目标用量分别为 3.4、2.4。去掉两笔预留后，煤变为 17/6 和 2.4。

**P3 · 补齐假设煤源、沙源**

```json
{
  "balance": true,
  "targetResourceId": "item:graphite",
  "targetPerSecond": 0.6,
  "recipes": [
    {"id":"press","craftTimeSeconds":1.5,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":2,"basis":"perCraft"}],"outputs":[{"resourceId":"item:graphite","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"smelter","craftTimeSeconds":0.6666666666666666,"status":"verified","inputs":[{"resourceId":"item:coal","type":"item","value":1,"basis":"perCraft"},{"resourceId":"item:sand","type":"item","value":2,"basis":"perCraft"},{"resourceId":"power:electricity","type":"power","value":30,"basis":"perSecond"}],"outputs":[{"resourceId":"item:silicon","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"coal-a","craftTimeSeconds":null,"status":"verified","inputs":[],"outputs":[{"resourceId":"item:coal","type":"item","value":3.5,"basis":"perSecond","outputMode":"co_product"}]},
    {"id":"sand","craftTimeSeconds":null,"status":"verified","inputs":[],"outputs":[{"resourceId":"item:sand","type":"item","value":4,"basis":"perSecond","outputMode":"co_product"}]}
  ],
  "additionalTargets": [
    {"id":"silicon","resourceId":"item:silicon","targetPerSecond":1.2},
    {"id":"gen1","resourceId":"item:coal","targetPerSecond":0.5},
    {"id":"gen2","resourceId":"item:coal","targetPerSecond":0.5}
  ]
}
```

这里的产率仅供算例使用。满载配煤源 2 台，能力 7，余量 19/6，利用率 23/42。紧缺时对照 1 台，目标余量 0.1，距满载还差 1/3。沙源两种口径均为 1 台。将 `coal-a` 输出的 `value` 改为 `3.8333333333333335`（23/6），满载变为 1 台，满载余量和缺口均为 0。

**P4 · 两个末端共用中间品和液体原料**

```json
{
  "balance": true,
  "targetResourceId": "item:a",
  "targetPerSecond": 0.4,
  "recipes": [
    {"id":"a","craftTimeSeconds":1,"status":"verified","inputs":[{"resourceId":"item:mid","type":"item","value":1,"basis":"perCraft"}],"outputs":[{"resourceId":"item:a","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"b","craftTimeSeconds":1,"status":"verified","inputs":[{"resourceId":"item:mid","type":"item","value":1,"basis":"perCraft"}],"outputs":[{"resourceId":"item:b","type":"item","value":1,"basis":"perCraft","outputMode":"co_product"}]},
    {"id":"mid","craftTimeSeconds":1,"status":"verified","inputs":[{"resourceId":"liquid:water","type":"liquid","value":3,"basis":"perCraft"}],"outputs":[{"resourceId":"item:mid","type":"item","value":1.5,"basis":"perCraft","outputMode":"co_product"}]}
  ],
  "additionalTargets": [{"id":"b","resourceId":"item:b","targetPerSecond":0.4}]
}
```

中间品满载要 2，配 2 台，水要 6。按目标折算中间品 0.8，对照 1 台，水要 1.6。再追加 `{"id":"m","resourceId":"item:mid","targetPerSecond":0.2}`，中间品两种需求变为 2.2 和 1，水变为 6 和 2。交换附加目标顺序后数值不变。

**反例 · 缺少配方验证状态**

```json
{"balance":true,"targetResourceId":"item:coal","targetPerSecond":1,"recipes":[{"id":"mine","craftTimeSeconds":null,"inputs":[],"outputs":[{"resourceId":"item:coal","type":"item","value":1,"basis":"perSecond","outputMode":"co_product"}]}]}
```

组合返回 `unavailable`、`UNVERIFIED_RECIPE` 和空明细。仅在核实后补上 `"status":"verified"`。同一连接可立即重试 P3。若停用配平，省略开关即可沿用旧入口。

### 4.5 `macroModelTools`（11 个）

> 批量建造、拆除、自动寻路布线、矿簇密铺、蓝图放置与 RTS 群控宏；仅在 `macro` 轨道开放。

| 工具名 | 核心用途 | 关键参数 | 读写/副作用 | 位置/约束 | `bridgeSession` |
| --- | --- | --- | --- | --- | --- |
| `route_conveyor` | A* 静态方向预检后布线；检查物品传送带方块、阵营、地形、占位、接收方向、解锁/禁令与预算，不以相邻代替连通 | `x1`/`y1`/`x2`/`y2` (`int`, 必填), `block` (默认 `"conveyor"`，须为 `Conveyor` 方块), `allowJunction` (`boolean`, 默认 `true`), `dryRun` (`boolean`, 默认 `false`), `team` (`string`, 可选) | `dryRun=true` 为只读 `PREVIEW`；否则前台返回 `QUEUED`，服务端验证后可返回 `COMPLETED` | Bridge | 总是 |
| `auto_mine_vein` | 对整组桥阵候选先锁定全部钻位；普通带可转弯并优先，后续支路汇入已证明可达目标的共享物流网络。桥仅用于跨越障碍、不可安全升级的既有物流或保护目标矿格，每条新钻头支路最多一跳，整批最多八对；所有入选钻头都须有可证明路径 | `ore` (默认 `"copper"`), `drill` (默认 `"mechanical-drill"`), `belt` (默认 `"conveyor"`), `layout` (`"auto"\|"comb-v-sandwich"\|"comb-h-sandwich"\|"bridge-lattice-2x2"`, 默认 `"auto"`), `maxDrills` (`int 1..32`, 默认 `16`), `minCoverage` (`int 1..9`, 默认 `2`), `fillCluster`/`mergeToBelt`/`connectToCore`/`allowJunction` (`boolean`, 默认 `true`), `centerX`/`centerY`/`targetX`/`targetY` (`int`, 可选), `searchRadius` (`int 12..80`, 可选), `team` (`string`, 可选) | 写世界 / 扣材料；前台排队只表示受理 | Bridge | 总是 |
| `place_library_schematic` | 从本地 `schematics-library/` 读取指定 `id` 蓝图并放置（拟真扣费与科技检查；缺库见兼容文档） | `id` (`string`, 必填), `x`/`y` (`int`, 必填), `team` (`string`, 可选) | 写世界 / 读本地蓝图库 | MCP + Bridge | 总是 |
| `batch_actions` | 按顺序执行 `place_block`/`deconstruct`/`configure_block`（硬上限 100 项，超限整批拒止） | `actions` (`array`, 必填, `>=1`, 硬上限 `100`), `stopOnError` (`boolean`, 可选, 默认 `true`) | 写世界 / 逐项返回状态 | Bridge | 总是 |
| `place_line` | 按直线或 L 型曼哈顿路径批量铺设方块（最多 80 格，自动计算朝向） | `block` (`string`, 必填), `x1`/`y1`/`x2`/`y2` (`int`, 必填), `order` (`"xy"\|"yx"`, 默认 `"xy"`), `rotation` (`int 0..3`, 可选), `team` (`string`, 可选) | 写世界 / 扣材料 | Bridge | 总是 |
| `deconstruct_area` | 拆除指定坐标或矩形区域内的己方建筑（拟真按原版 50% 返还材料） | `x`/`y` (`int`, 必填), `width`/`height` (`int 1..20`, 默认 `1`), `team` (`string`, 可选) | 写世界 / 返还材料 | Bridge | 总是 |
| `avatar_mine` | 指挥 AI 虚拟化身采矿（指定坐标、矿物或自动采矿） | `item` (`string`, 可选), `x`/`y` (`int`, 可选) | 写世界 / 自动采矿宏 | Bridge | 总是 |
| `place_schematic` | 在指定左下角坐标放置本地蓝图或 Base64 蓝图字符串（拟真校验扣材料） | `name` (`string`, 可选), `base64` (`string`, 可选), `x`/`y` (`int`, 必填), `team` (`string`, 可选) | 写世界 / 扣材料 | Bridge | 总是 |
| `command_units` | RTS 批量指挥己方部队执行 v8 `UnitCommand` 指令 | `command` (`"move"\|"repair"\|"rebuild"\|"assist"\|"mine"`, 默认 `"move"`), `unitIds` (`int[]`, 可选), `unitType`/`team` (`string`, 可选), `x`/`y` (`int`, 可选) | 写世界 / 批量指挥 | Bridge | 总是 |
| `player_mine` | 自动驾驶 AI 玩家飞船采矿，背包满后自动飞回核心倒矿 | `item` (`string`, 可选), `x`/`y` (`int`, 可选) | 写动作 / 客户端自动驾驶 | Bridge / 客户端模式 | 总是 |
| `clear_build_plans` | 清空 AI 玩家当前的建造/拆除队列 | 无 | 写动作 / 清空队列 | Bridge / 客户端模式 | 总是 |

### 4.6 采矿与自动布线回执语义

`route_conveyor` 与 `auto_mine_vein` 返回 `status`：`PREVIEW` 仅用于 `route_conveyor(dryRun=true)`，表示预检方案可行；`QUEUED` 只表示前台 `BuildPlan` 已受理；`COMPLETED` 表示服务端同一世界会话中本次预期实体和朝向都读回一致且无已知失败；`FAILED` 表示已知失败；`UNKNOWN` 表示无法确认结果。失败响应的 `partial=true` 表示本次已有可确认副作用（如材料扣除、排队或实体写入）；没有新增计划或写入时为 `false`。`COMPLETED` 不证明真实物品连续输送或产量。

`auto_mine_vein(connectToCore=false)` 可规划并施工钻头，但只报告本地矿簇、钻头和施工回执，不声明连接了目标。`plannedTargetConnectionProven` 表示所有入选钻头的路由通过静态方向和接收预检，即使执行后来失败也保留该规划事实；兼容字段 `targetConnectedClaim` 只会在 `COMPLETED` 且目标连接预检通过时为 `true`。桥阵规划先预留所选钻头的完整矩形足迹，再把核心连通带和已规划普通带/交叉器纳入共享有向网络；后续钻头优先汇入已证明可达目标的网络。普通带搜索允许转弯，交叉器按各自进料方向分通道；桥阵每条新钻头支路最多一跳，整批唯一桥对最多八对。桥仅在跨度内有实际障碍、不可安全升级的既有物流或需要保护的目标矿格时准入；桥用途标签为 `跨障`、`保护矿格`、`跨既有带` 或符合簇内条件的 `晶格短跳`。桥端按目标侧向钻头的逆拓扑顺序施工，接收端先放置并保持 `link == -1`，发送端用原版 `Point2.pack` 配置为指向接收端的单向链接；服务端读回发送端 `link` 和 `linkValid`。远程前台只在两端 `BuildPlan` 均读回受理时返回 `QUEUED`，不会把未确认链接报成 `COMPLETED`。`bridgeEndpoints.cfg`/`link` 在未链接时为 `null`；远程排队端点另以 `plannedCfg` 表示待执行配置；链接有效性尚未由服务器读回时 `linkValid` 为 `null`。

兼容布尔字段 `route_conveyor.ok` / `route_conveyor.routed` 与 `auto_mine_vein.ok` 仅在各工具可成功的状态为 `true`：布线的 `PREVIEW`、`QUEUED`、`COMPLETED` 和采矿的 `QUEUED`、`COMPLETED`；`FAILED`、`UNKNOWN` 均为 `false`。`placedDrills`、`placedBelts`、`placedJunctions`、`placedBridges` 只计本次读回确认的实体；`planned*`、`enqueued*`、`verified*` 与 `skippedCount` 分开报告。`skippedCount` 保持兼容，等于 `planningSkippedCount + executionFailedCount`；`skipDiagnostics` 分别给出 `belowCoverageThreshold`、`noNewCoverage`、`occupancyConflict`、`noFeasibleRoute`、`insufficientBudget` 和施工失败数。`auto_mine_vein` 的 `coveredOreTiles` 保留为 `plannedCoveredOreTiles` 的兼容别名：只统计本次 BFS 锁定目标连通矿簇与有效钻头覆盖的交集，重复覆盖只计一次；不计相邻异簇、不是本次新建数量、已确认覆盖或产量。`preexistingCoveredOreTiles` 与 `confirmedCoveredOreTiles` 使用同一目标矿簇集合。BFS 最多扫描 400 格，`clusterScannedLimit` 固定为 `400`；`clusterTruncated=true` 表示目标矿簇超过扫描集合，覆盖率只适用于已扫描集合，不能解读为完整矿簇覆盖。

前台已有任意建造或拆除 `BuildPlan` 时，`route_conveyor` 与 `connectToCore=true` 的 `auto_mine_vein` 返回 `FAILED/PREEXISTING_BUILD_QUEUE` 且不增加队列；无法读取队列时返回 `UNKNOWN` 且不增加队列。A* 只在搜索空间耗尽后报告 `UNREACHABLE`；节点上限仍有待搜索节点时报告 `BUDGET_EXHAUSTED`。目标满载不视为永久拒收，但只有静态接收方向可证明时才纳入路线。

### 4.7 联机世界写入节流回执

Bridge 在进程启动时读取一次 `MINDUSTRY_MCP_ACTION_RATE_PER_SEC` 与 `MINDUSTRY_MCP_ACTION_BURST`，并由当前进程中的 Bridge 实例共享一个同步令牌桶。`MINDUSTRY_MCP_ACTION_RATE_PER_SEC` 必须为 `1..1000` 的整数（单位：实际写入提交/秒）；未配置或空白表示明确关闭节流。`MINDUSTRY_MCP_ACTION_BURST` 必须为 `3..10000` 的整数；未设置时为 `max(3, rate)`。只设置 burst、格式错误或超范围时，受保护写操作 fail-closed 返回 `errorCode: "THROTTLE_CONFIG_INVALID"`；只读工具不受影响。进程重启后令牌桶重新满额；切房或重连不会重置额度。

受保护入口包括 `place_block`、`configure_block`、`place_line`、`deconstruct_area`、`batch_actions`、`write_logic`、`link_logic`、`place_schematic`、`route_conveyor` 与 `auto_mine_vein`。每次实际提交建造计划、方块配置、拆除、桥端链接配置或逻辑写入前扣一个令牌；批次与宏按实际子项逐项扣额。`route_conveyor(dryRun=true)` 为只读预览，不扣额。节流器不会在 Arc 主线程 sleep，也不会静默排队。

完全拒绝时返回业务 JSON：`errorCode: "THROTTLED"`、`errorMessage`、`retryAfterMs`、`executed: false`、`acceptedCount: 0`、`partial: false`。部分执行后遇到节流会立即停止后续提交（`batch_actions` 即使 `stopOnError=false` 也停止），保留真实已完成/已排队结果，并返回 `executed: true`、实际 `acceptedCount`、`partial: true` 与 `retryAfterMs`；每个未执行批次子项会标记为未执行。宏继续保留既有 `status`、`planned*`、`queued*`、`verified*` 字段，`acceptedCount` 只在有真实提交时返回且按实际提交计数。

此节流器只限制上述 Bridge 写入入口提交的世界操作；它不保证限制 `command_units(repair/rebuild)` 引发的单位自主建造活动。

---

## 五、内置 MCP Prompts（2 个）

| Prompt 名 | 用途 | 参数 |
| --- | --- | --- |
| `mindustry_serpulo_survival` | Serpulo 生存塔防开荒标准操作指南（拟真模式、坐标朝向、科技顺序、矿脉/防线/`dropZoneRadiusTiles` 铁律） | 无 |
| `mindustry_coop_mode` | 人机联机协作指南（响应聊天、化身可见、禁止随意拆人类建筑与存档留痕） | 无 |

---

## 六、一致性校验与维护说明

每次增删或重命名 `mcp-server/src/index.ts` 中的工具后，须同步更新 `schemas/tool-profiles.json`、本文档及 [agent-runner/tests/toolProfiles.test.mjs](../../agent-runner/tests/toolProfiles.test.mjs)，并执行：

```text
cd agent-runner && npm run build && npm test
cd mcp-server && npm run typecheck && npm run build
node scripts/smoke-test.mjs
```
