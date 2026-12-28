# Git 提交信息规范

> 类别：协议
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：提交 type、scope、暂存区门禁或远端推送规则变化时同步更新。

## 一、提交格式

```text
<type>(<scope>): <简短标题>

<详细说明（可选，多行，说明动机与影响）>
```

- 标题 ≤ 72 字，末尾不加句号，类名/文件名保留英文原文，描述使用简体中文。
- 多个子项用 `|` 分隔。

## 二、Type 与 Scope

- **Type（英文）**：`add` | `fix` | `change` | `refactor` | `remove` | `docs` | `perf` | `test`
- **Scope（英文）**：`gov` | `lic` | `bridge` | `mcp` | `runner` | `agent` | `skills` | `schematics` | `scripts` | `docs` | `tool` | `*`

## 三、每批提交前强制检查

1. 核对 `git diff --cached --name-only`：确认未混入并行改动，且绝不包含 `.local/`、`schematics-library/`、`runtime/`、`.env`（保留 `!agent-runner/.env.example` 例外）。
2. 执行 `git diff --cached --check` 排查空白/冲突标记错误。
3. 扫描实际暂存 blob 内容（`git show :<path>`）确认零本机绝对路径、零邮箱、零真实凭据/密钥、零私人账号池 ID 与 T3 会话 UUID（正则须带边界与长度限制，避免误伤 `task-dispatch` 等正常标识）。
4. 提交后复核当次提交树，防止中间提交残留敏感内容。

## 四、远端与发布边界

- 未经项目所有者明确确认远端仓库地址、公开/私有状态、`LICENSE` 与最终隐私/依赖审计前，**严禁配置 remote、执行 `git push` 或发布 Release**。
- 严禁 `--force` 强推重写历史、严禁未经授权重置或删除用户文件。
