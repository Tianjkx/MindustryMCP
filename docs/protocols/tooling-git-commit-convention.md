# Git 提交信息规范（项目补充）

> 类别：协议
> 阶段：现行
> 最后更新：2027-01-01
> 维护说明：通用提交格式、分批提交与暂存区门禁由 DevKit 单一维护（`devkit protocols --show git-commit-convention`）；本文保留 MindustryMCP 专属 Scope、公开仓敏感路径例外与远端发布边界。

## 一、与 DevKit 通用规范的关系

提交消息格式（`<type>(<scope>): <简短标题>`，标题 ≤72 字、末尾不加句号、简体中文描述、多子项用 `|` 分隔）及每批提交前通用检查，统一以 `devkit protocols --show git-commit-convention` 为准。

## 二、MindustryMCP 专属 Type 与 Scope

- **Type（英文）**：`add` | `fix` | `change` | `refactor` | `remove` | `docs` | `perf` | `test`
- **Scope（英文）**：`gov` | `lic` | `bridge` | `mcp` | `runner` | `agent` | `skills` | `schematics` | `scripts` | `docs` | `tool` | `*`

## 三、公开仓每批提交前强制检查

1. 核对 `git diff --cached --name-only`：确认未混入并行改动，且绝不包含 `.local/`、`schematics-library/`、`runtime/`、`.worktrees/`、`.env`（保留 `!agent-runner/.env.example` 例外）。
2. 执行 `git diff --cached --check` 与 `devkit check-privacy --staged` 排查空白/冲突标记错误及暂存 blob 隐私风险（零本机绝对路径、零邮箱、零真实凭据/密钥、零私人账号池 ID 与 T3 会话 UUID）。
3. 提交后复核当次提交树，防止中间提交残留敏感内容。

## 四、远端与发布边界

- 未获项目所有者明确授权前，**严禁配置/改写 remote、变更公开/私有状态、执行 `git push` 或发布 Release**。
- 严禁 `--force` 强推重写历史、严禁未经授权重置或删除用户文件。
