# 文档治理与生命周期协议（项目补充）

> 类别：协议
> 阶段：现行
> 最后更新：2027-01-01
> 维护说明：通用文档治理与正交双字段格式规范由 DevKit 单一维护（`devkit protocols --show docs-governance` 与 `devkit protocols --show doc-format`）；本文保留 MindustryMCP 专属目录布局、公开仓公私隔离与变更联动命令。

## 一、与 DevKit 通用规范的关系

长期规范不写过程流水、文档头正交双字段（`> 类别：` × `> 阶段：`）、UTF-8 无 BOM 与机生视图严禁手改等通用原则，以 `devkit protocols --show docs-governance` 和 `devkit protocols --show doc-format` 为准，校验范围由根目录 [.devkit.json](../../.devkit.json) 声明。

## 二、MindustryMCP 专属公私隔离与目录布局

- **公开仓公私隔离**：任何包含真实供应商账号、邮箱、本机目录或 T3 会话 UUID 的内容必须放进被 `.gitignore` 忽略的 `.local/`，严禁写入公开文档。
- **目录布局**：
  - `docs/protocols/`：对接 DevKit 通用协议的项目专属补充条款（`阶段：现行`）
  - `docs/standards/`：子代理使用与项目可选模板建议
  - `docs/plans/`：计划总导航 `README.md`、实施草案/计划与 `dispatch/` 11 域分片
  - `docs/indexes/`：机生只读索引页（如脱敏模型通告）
  - `docs/designs/`（按需）：宏观设计与第三方调研长文
  - `docs/archive/`（按需）：已结项历史计划与评审证据归档
  - `MindustryAgent/`：游戏内自主游玩 Agent 专属目录，与开发治理文档严格分离

## 三、变更联动检查

- 修改 `schemas/docs/agent-model-policy.example.json` → 运行 `python -B tools/data/gen_agent_model_policy.py --write --check`（薄转发至 DevKit）。
- 修改 `docs/plans/dispatch/*.json` → 运行 `python -B tools/data/task_dispatch.py --write` 并复核 `--check --ready --conflicts`（只读复核等价于 `devkit dispatch --check --ready --conflicts`，禁止通用入口写账）。
- 通用体检 → 运行 `devkit check-docs --check`、`devkit check-privacy --staged` 与 `devkit doctor`。
- 修改跨文件链接 → 按 **Markdown 文件所在目录** 核验相对路径真实存在，零本机 `file:///` 绝对路径。
