# 文档治理与生命周期协议

> 类别：协议
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：文档元数据字段、目录布局或机生视图规则变化时同步更新。

## 一、核心原则

1. **规范与过程流水分离**：长期契约（`AGENTS.md`、`docs/protocols/`、`docs/standards/`）只维护现行规则与接口边界，**严禁追加调试日志、单次耗时流水或本机绝对路径**。
2. **公私配置彻底隔离**：任何包含真实供应商账号、邮箱、本机目录或 T3 会话 UUID 的内容必须放进被 `.gitignore` 忽略的 `.local/`，不得写入公开文档。
3. **机生视图严禁手改**：`docs/indexes/agent-model-policy.md` 由 `tools/data/gen_agent_model_policy.py` 从脱敏示例生成；`docs/plans/README.md` 的 `task-dispatch` 区块由 `tools/data/task_dispatch.py` 从分片生成。
4. **文档头正交双字段**：现行非归档文档统一声明 `> 类别：`（`规范`/`协议`/`设计`/`计划`/`附件`/`建议`/`索引`）× `> 阶段：`（`草案`/`施行`/`现行`/`归档`）。

## 二、目录布局

- `docs/protocols/`：人机协作、拷问、派发、提交与治理协议（`阶段：现行`）
- `docs/standards/`：子代理使用与可选模板建议
- `docs/plans/`：计划总导航 `README.md`、实施草案/计划与 `dispatch/` 11 域分片
- `docs/indexes/`：机生只读索引页
- `docs/designs/`（按需创建）：宏观设计与第三方调研长文
- `docs/archive/`（按需创建）：已结项历史计划与评审证据归档

## 三、变更联动检查

- 修改 `schemas/docs/agent-model-policy.example.json` → 运行 `python -B tools/data/gen_agent_model_policy.py --write --check`。
- 修改 `docs/plans/dispatch/*.json` → 运行 `python -B tools/data/task_dispatch.py --write` 并复核 `--check --ready --conflicts`。
- 修改跨文件链接 → 按 **Markdown 文件所在目录** 核验相对路径真实存在，零本机 `file:///` 绝对路径。
