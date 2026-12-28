# 项目 Agent 会话与子代理模型通告

> 类别：索引
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：本页为自动生成的只读视图，严禁手改。公开仓库仅存放脱敏示例；个人真实账号池请写入被 `.gitignore` 忽略的 `.local/agent-model-policy.json`，再运行 `python -B tools/data/gen_agent_model_policy.py --policy .local/agent-model-policy.json --output .local/agent-model-policy.md --write`。

<!-- GENERATED: schemas/docs/agent-model-policy.example.json -->

## 一、当前任务分级摘要

当前配置 **3** 类任务分级、登记 **3** 个供应商实例（启用 **2** 个）：

- **普通任务（`ordinary`）**：号池范围 `series` · 系列 `example-primary` → `example_primary_codex` ｜ 模型 `example-coding-model` ｜ 参数 `reasoningEffort=high, serviceTier=default`
- **复杂任务（`complex`）**：号池范围 `series` · 系列 `example-primary` → `example_primary_codex` ｜ 模型 `example-coding-model` ｜ 参数 `reasoningEffort=high, serviceTier=default`
- **只读审查（`readonly_review`）**：号池范围 `single` → `example_review_provider` ｜ 模型 `example-review-model` ｜ 参数 `reasoningEffort=high`

## 二、任务类别边界与回退红线

| 类别 | 适用范围 | 号池范围 | 账号池 | 模型 ID | 固定 `options` | 基础边界举例 |
|---|---|---|---|---|---|---|
| **普通任务** (`ordinary`) | 明确写集内的原子开发卡、常规脚本与测试补充、局部文档更新。 | `series` (`example-primary`) | `example_primary_codex` | `example-coding-model` | `reasoningEffort=high, serviceTier=default` | · 单个模块内的常规接口增强与对应单元测试<br>· 局部脚本修复、配置校验与文档格式同步 |
| **复杂任务** (`complex`) | 跨模块架构设计、公共接口定义、多轮 Act 2 独立评审与难定位故障排查。 | `series` (`example-primary`) | `example_primary_codex` | `example-coding-model` | `reasoningEffort=high, serviceTier=default` | · 跨 bridge-mod 与 mcp-server 的数据契约重构与线程安全排障<br>· Act 2 跨模型深度只读计划评审（最多 5 轮） |
| **只读审查** (`readonly_review`) | 纯只读源码巡检、第三方仓库调研、Diff 一致性检查与轻中量核对。 | `single` | `example_review_provider` | `example-review-model` | `reasoningEffort=high` | · 核查 API、行号、许可证与依赖边界（严禁修改仓内任何文件）<br>· 常规单卡 Diff 巡检与文档一致性核查 |

### 不可静默降级红线

- **普通任务**：目标不可用时如实报告阻塞，严禁未经项目所有者同意静默降低推理强度或切出授权号池。
- **复杂任务**：目标不可用时如实报告阻塞，严禁私自切换档位或切出授权号池。
- **只读审查**：仅在获得预先授权的同池备选时切换；否则如实报告阻塞。

## 三、号池范围模式

- **`single`**：单账号指定：仅在明确指定的 1 个已启用 providerInstanceId 上运行。
- **`series`**：系列号池：在同一 series 下的全部已启用账号之间统一调度与轮换。
- **`all`**：全量池：允许跨全部已启用且支持目标模型的供应商实例调度。

## 四、供应商目录

| `providerInstanceId` | 展示名称 | 驱动 | 所属 `series` | 状态 | 默认选项 | 说明 |
|---|---|---|---|---|---|---|
| `example_primary_codex` | 示例主账号（占位） | `codex` | `example-primary` | ✅ 启用 | `reasoningEffort=medium, serviceTier=default` | 占位示例。请复制到 .local/agent-model-policy.json 并按你本机的实际供应商能力表填写。 |
| `example_review_provider` | 示例审查账号（占位） | `codex` | `example-review` | ✅ 启用 | `reasoningEffort=high` | 占位示例。建议只读审查与实现账号保持分离，防止自写自审。 |
| `example_disabled_provider` | 示例禁用实例（占位） | `disabled` | `disabled` | ⛔ 已禁用 | `（无）` | 禁用实例仅用于目录记录，不可被任何任务类别选中。 |

## 五、通告与回传配置

- **权威通告路径**：`.local/agent-model-policy.md`
- **主控回传配置**：`.local/dispatch-controller.json`（真实 UUID 仅存本机忽略文件，不进公开仓库）
- **同步要求**：变更本地私人策略真源并通过 --check 后，新建子代理与新会话直接读取 .local/agent-model-policy.md；如项目有在途协作会话，主控须通过消息工具同步通告最新变更。真实账号与会话 ID 严禁提交入公开仓库。
