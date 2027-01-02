# T3 Code 子代理使用与复用建议

> 类别：建议
> 阶段：现行
> 最后更新：2026-12-28
> 维护说明：T3 Code 子代理派发、模型策略读取或同线程续聊规则变化时同步更新。

## 一、先分清三种执行方式

| 方式 | 适用场景 | 禁止滥用 |
|---|---|---|
| **主控直接做** | 简单检索、1–3 个同职责文件小改、快速验证与轻量脚本 | 不为形式主义拆分几分钟能完成的小事 |
| **`delegate_task`** | **评审与只读工作**：独立只读调研、Act 2 跨模型计划评审、只读 Diff 复核 | 已有同身份 `childThreadId` 可续接时严禁重复新建；**常规实施任务不再默认走子代理** |
| **`t3_thread_launch`** | **实施任务默认方式**：带独立 `TaskCard` 与独立 Git worktree 的功能/修复/文档实施会话（方便项目所有者随时点开接手与干预） | 不得把纯只读调研或 Act 2 多轮复核开成顶级会话 |

## 二、子代理复用与 `t3_thread_send` 续聊规则

以下场景**必须复用首次委派返回的同一个 `childThreadId`**，严禁重复新建 `delegate_task` 或对其误用原生 `send_message` / `send_input`：
1. **Act 2 同一评审方的 Round 2–5 增量复核**；
2. 对同一调研任务的追问与补查；
3. 同一子任务在 2 轮上限内的局部返修。

标准步骤：先用 `tool_search` 查 `t3_thread_send`，再通过 `tool_call` 调用 `t3_thread_send(threadId=childThreadId, message="<增量内容>", mode="auto")`，随后异步等待完成唤醒，**严禁轮询**。

仅在需要上下文盲审隔离、主动切换不同跨模型评审者、并行隔离 worktree 或原线程不可用时，才允许新建 `delegate_task`。

## 三、派发前核对与模型策略

1. 首次调用 `delegate_task` 前调用 `orchestrator_capabilities` 核验当前真实可用供应商、模型和参数。
2. 开发代理统一使用本机 DevKit V2 共享策略。派发前运行 `devkit model-policy --show-source`，仅接受 `global-shared`，再执行 `devkit model-policy --check`。按规划、实施、评审、调研、验收及简单、复杂、攻坚三级选择任务，通过 `devkit model-policy --resolve <任务> <难度> <权限>` 获取目标。权限以实际授权为上限。来源不符、策略缺失或校验失败时停止派发，禁止使用仓内示例、降档或跨池。
3. 派发与取消均遵守宿主规范：不轮询 `task_status`；终止不再需要的子任务使用 `task_cancel`。

## 四、任务会话标准收尾流程

每个已完成的任务会话收尾时，主控必须依次执行：
1. 核对并提交该任务产生的全部 diff（确认已干净合入 `main`、工作树无未提交改动）；
2. 定向清除其独占临时产物、临时 worktree 目录及已合入的 `t3/*` 临时分支指针（严禁触碰共享 `runtime/`、`.local/`、`schematics-library/`）；
3. 调用 `t3_thread_organize(action="settle")` 将该任务会话标记收尾（避免侧栏堆积已完成会话）。
