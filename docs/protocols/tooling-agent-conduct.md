# 八荣八耻 PLUS：九条开发行为准则（项目补充）

> 类别：协议
> 阶段：现行
> 最后更新：2027-01-01
> 维护说明：通用九条准则由 DevKit 单一维护（`devkit protocols --show agent-conduct`）；本文仅补充 MindustryMCP 专属架构与实证红线，审批、模式与提交细则以 `AGENTS.md` 与 `tooling-agent-workflow.md` 为准。

本仓库完整继承 DevKit 通用九条开发行为准则（运行 `devkit protocols --show agent-conduct` 查阅原文），并在 MindustryMCP 落地以下项目专属口径：

1. **接口查证范围**：涉及游戏通信或内容目录前，须查本项目源码、官方 Mindustry v8 (160.9) API 与实际依赖版本，核对参数、返回值、Arc 主线程约束与失败行为；找不到依据如实说明。
2. **业务与许可裁决**：游戏拟真规则、MCP `atomic` / `computed` / `macro` 评测口径与 `GPL-3.0-only` 许可证选择以权威规范和项目所有者裁决为准。
3. **复用与洁净室顺序**：优先复用项目既有实现、Mindustry 原生 API 与兼容许可证成熟方案；严禁将 `LicenseRef-MITNC-1.0`、`CC BY-NC-SA` 或权属不明代码复制进主仓。
4. **实测真实性**：严禁用零测试匹配、跳过测试、篡改波次计数、注入资源或将 `QUEUED` 伪报为 `COMPLETED` 冒充通过；CLI 门禁与静态预检绝不替代游戏实机验收。
5. **边界与隔离保护**：严守 `godMode=false`、`BridgeDispatcher` Arc 主线程调度、`127.0.0.1` 回环鉴权、`ExactWriteSet` 及隔离 `runtime/`（未经明确另批严禁触碰 Steam 存档）；收尾只定向清理本会话独占临时产物，严禁改动 `.local/`、`runtime/` 或 `schematics-library/`。
