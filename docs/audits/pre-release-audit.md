# 开源前全量可达历史、隐私与合规最终审计报告（`GOV-01-03`）

> 类别：审计报告
> 阶段：终审快照
> 最后更新：2026-12-28
> 审计基线 `HEAD`：`bea84c4de15807aa771a1f862a0c082107c702b0`（`change(gov): 领取最后双卡 BEN-02-04 与 GOV-01-03 进入 ACTIVE 实施态`）
> 关联文档：[可复现构建说明](../guides/reproducible-build.md) ｜ [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) ｜ [兼容矩阵与已知问题](../reference/compatibility-and-known-issues.md) ｜ [LICENSE](../../LICENSE)

> **发布红线声明**：本项目当前**未创建公开仓库、未配置任何 Git `remote`、未执行 `git push` 或发布 Release**。本报告仅如实记录自动化扫描与人工核定结果；是否对外开源、何时开源以及是否先清理辅助引用（`refs/t3/*`），均须由项目所有者最终亲决。
>
> **脱敏声明**：本报告严禁抄录任何本机绝对路径、私人邮箱、Token、密钥、真实会话 UUID 或会触发正则扫描的字面示例串；所有历史命中均仅记录提交 SHA 前缀、blob SHA 前缀、仓库相对路径、脱敏类别、数量与风险定性。

---

## 一、审计方法与范围（可复现）

为避免漏检非当前分支上的历史对象，本审计覆盖仓库**全部 refs 可达对象**：

1. **枚举全部 refs 与可达提交**：`git show-ref` + `git rev-list --all`；
2. **高速枚举全部去重命名对象**：单次 `git rev-list --all --objects` 收集全部 `(path, sha)`，按每批 `500` 个 SHA 经 `git cat-file --batch-check` 过滤出全部唯一 `blob`；
3. **逐 blob 内容扫描**：按每批 `500` 个 SHA 经 `git cat-file --batch` 读取全部唯一可达 blob，跳过含 `\x00` 的二进制对象，对全部文本 blob 执行隐私/凭据与第三方禁复用关键字正则扫描；
4. **当前树对照**：`git ls-tree -r --full-tree HEAD` 核查当前工作基线；
5. **提交元数据扫描**：`git log --all` 检查全部可达提交的 author email、committer email 与 commit message；
6. **命中溯源**：对每项命中额外核对 `refs/heads/main` 与 `refs/t3/*` 可达归属，区分“分支历史风险”与“本地工具自动快照（`refs/t3/orchestration-v2/checkpoints/*`）”。

### 规模统计（实测，耗时 `9.77s`，脚本退出码 `0`）

| 指标 | 实测值 |
| --- | --- |
| `total_refs` | **247**（`refs/heads/*`: `2`；`refs/t3/*`: `245`；`refs/remotes/*`: `0`；`refs/tags/*`: `0`） |
| `all_reachable_commits` | **427** |
| `main_reachable_commits` | **182** |
| `unique_named_shas` | **1832**（`blob`: `1197`；`tree`: `635`） |
| `unique_path_blob_pairs` | **1197** |
| `HEAD` 文件数 | **199** |
| `text_blobs_scanned` | **555**（共 `5,839,010` 字节） |
| `binary_blobs_skipped` | **642**（含 `\x00`） |
| `git remote -v` | **空（0 个远端）** |

---

## 二、正则规则正反例自检结果

### 2.1 禁止路径正则自检（`24/24 PASS`）

| 规则标识 | 正则模式 | 自检覆盖（正例命中 / 反例不命中） | 结果 |
| --- | --- | --- | --- |
| `local_dir` | `(^|/)\.local/` | `.local/...`、`docs/.local/...` 命中；`docs/local/...` 不命中 | `PASS` |
| `runtime_dir` | `(^|/)runtime/` | `runtime/...`、`src/runtime/...` 命中；`src/runtime-helper.ts` 不命中 | `PASS` |
| `schematics_library` | `(^|/)schematics-library/` | `schematics-library/catalog.json` 命中；`docs/schematics-library-note.md` 不命中 | `PASS` |
| `msav_file` | `\.msav$` | `saves/test.msav` 命中；`docs/msav-format.md` 不命中 | `PASS` |
| `env_file` | `(^|/)\.env($|\.(?!example$|sample$))` | `.env`、`agent-runner/.env`、`.env.local`、`.env.production` 命中；`.env.example`、`.env.sample` 不命中 | `PASS` |
| `node_modules` | `(^|/)node_modules/` | `node_modules/...`、`mcp-server/node_modules/...` 命中；`docs/node_modules_note.md` 不命中 | `PASS` |
| `dist_dir` | `(^|/)dist/` | `dist/...`、`mcp-server/dist/...` 命中；`docs/distribution.md` 不命中 | `PASS` |

### 2.2 内容隐私与凭据正则自检（`14/14 PASS`）

为防止报告正文自身触发扫描，下表仅以脱敏描述列出规则与自检断言结果：

| 规则标识 | 规则摘要 | 自检断言（脱敏） | 结果 |
| --- | --- | --- | --- |
| `openai_sk` | 边界限定（左侧非字母数字）+ `sk` 前缀 + 短横线 + 20 位以上 `[A-Za-z0-9_-]` | `task-dispatch` 不命中；合成 24 位以上 `sk` 测试串命中；左侧紧贴字母的前缀不命中；短串不命中 | `PASS` |
| `github_ghp` | `ghp` 前缀 + 下划线 + 20 位以上字母数字 | 合成长串命中；短串不命中 | `PASS` |
| `google_aiza` | `AIza` 前缀 + 25 位以上 `[A-Za-z0-9_-]` | 合成长串命中；短串不命中 | `PASS` |
| `win_user_path` | Windows 盘符 + 冒号 + `\Users\` | 合成 Windows 用户路径命中；POSIX `/home/...` 不命中 | `PASS` |
| `file_uri` | `file` 协议加冒号及三斜杠前缀 | 合成 `file` 三斜杠 URI 命中；`https://example.com/a` 不命中 | `PASS` |
| `private_email` | 常见个人邮箱域名（`qq`/`gmail`/`163`/`126`/`outlook`/`hotmail` `.com`） | `@example.com` 不命中；合成个人域名邮箱命中 | `PASS` |

---

## 三、禁止路径审计结果

| 规则标识 | 全部 refs 可达命中（`unique_path_blob_pairs`） | `refs/heads/main` 可达命中 | `HEAD` 当前树命中 | 风险定性 |
| --- | --- | --- | --- | --- |
| `local_dir` | `0` | `0` | `0` | 指定正则零命中 |
| `runtime_dir` | `0` | `0` | `0` | 指定正则零命中 |
| `schematics_library` | **`722`** | **`0`** | **`0`** | **仅存于本地 `refs/t3/*` 快照**（17 个 T3 checkpoint 提交）；主线自基线 `79c1aed800b1` 起已通过 `.gitignore` 彻底排除 |
| `msav_file` | `0` | `0` | `0` | 指定正则零命中 |
| `env_file` | `0` | `0` | `0` | 指定正则零命中 |
| `node_modules` | `0` | `0` | `0` | 指定正则零命中 |
| `dist_dir` | `0` | `0` | `0` | 指定正则零命中 |

> **关键发布提示**：经 `git log --all -- schematics-library` 与 `git for-each-ref --contains` 溯源确认，全部 `722` 个 `schematics-library/*` 对象（1 个 `catalog.json` + 721 个 `.msch`）**仅存在于本地编排器生成的 `refs/t3/orchestration-v2/checkpoints/*` 引用中**（最早引用样例为 `refs/t3/orchestration-v2/checkpoints/Yzg0ZDFkNjAwNWM2NjY1ZmI3ZmE2ODIwYmM0YzE5ODA/ordinal/40`）。`refs/heads/main` 与 `HEAD` 均含 **`0`** 个蓝图库对象。未来若对外推送，**严禁执行 `git push --all` 或 `git push --mirror`**，否则会将 `refs/t3/*` 一并推上远端。

---

## 四、内容隐私与凭据审计结果

### 4.1 全部可达文本 blob 扫描（`555` 个文本 blob）

| 规则标识 | 全部可达命中 blob / 次数 | `HEAD` 文件命中 | 定位（SHA 前缀 / 路径 / 次数） | 核实与风险定性 |
| --- | --- | --- | --- | --- |
| `openai_sk` | `2` / `2` | `1` | `docs/plans/draft/wave8-final-eval-gov-plan.md`（L83；blob `83edd7fa3822` 非 `HEAD` 1 次、blob `ede6580111f9` 在 `HEAD` 1 次；采样提交 `b192fc8d4d18`） | **已核实为文档内正则自检合成测试样本**，非真实 API 密钥 |
| `github_ghp` | **`0` / `0`** | **`0`** | — | 指定正则零命中 |
| `google_aiza` | **`0` / `0`** | **`0`** | — | 指定正则零命中 |
| `win_user_path` | **`0` / `0`** | **`0`** | — | 指定正则零命中 |
| `file_uri` | `4` / `17` | `2` | ① `docs/plans/2026-12-27-continual-learning-agent-plan.md`（blob `3abb771418e9`，14 次，**仅在 `refs/t3/*` 快照 `abaf15015814` 中可达，不在 `main`/`HEAD`**）；② `docs/protocols/tooling-docs-governance.md`（L28；blob `71a273d3e39c`，1 次，在 `HEAD`）；③ `docs/plans/draft/wave8-final-eval-gov-plan.md`（L85；blob `83edd7fa3822` 与 `ede6580111f9`，各 1 次） | ① 为历史快照中已清理的 Windows 盘符本地 `file` URI（**已从 `main` 排除**，严禁推送 `refs/t3/*`）；②③ **已核实为规范禁用规则/审计模式字面描述**，无真实本机路径 |
| `private_email` | **`0` / `0`** | **`0`** | — | 指定正则零命中 |

### 4.2 全部可达提交元数据扫描（`427` 个提交）

对 `author_email`、`committer_email`、`commit_msg` 三个字段执行上述 6 条正则扫描：**`ZERO_HITS`（0 命中）**。

---

## 五、许可证与第三方合规核查

### 5.1 根目录许可证一致性

- `HEAD:LICENSE` 实测校验：确认为标准 **`GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007`** 全文（`674` 行，`LICENSE_IS_GPL_V3=True`）。
- 与 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md)、[README.md](../../README.md)、[AGENTS.md](../../AGENTS.md) 声明的 **`GPL-3.0-only`** 完全一致。

### 5.2 禁复用许可与仓库关键字全量扫描（`555` 个文本 blob）

| 关键字 | 命中 blob / 次数 | 涉及唯一路径数 | **非文档/源码路径数 (`non_doc_paths`)** | 涉及路径清单 |
| --- | --- | --- | --- | --- |
| `LicenseRef-MITNC-1.0` | `14` / `21` | `5` | **`0`** | `AGENTS.md`、`THIRD_PARTY_NOTICES.md`、`docs/indexes/third-party-reference-repos.md`、`docs/plans/draft/wave8-final-eval-gov-plan.md`、`docs/reference/compatibility-and-known-issues.md` |
| `CC-BY-NC-SA-4.0` | `9` / `11` | `4` | **`0`** | `THIRD_PARTY_NOTICES.md`、`docs/indexes/third-party-reference-repos.md`、`docs/plans/draft/wave8-final-eval-gov-plan.md`、`docs/reference/compatibility-and-known-issues.md` |
| `MaxRateCalculator` | `9` / `13` | `5` | **`0`** | `docs/indexes/third-party-reference-repos.md`、`docs/plans/draft/wave4-cmp-ben-plan.md`、`docs/plans/draft/wave7-wiring-ben02-gov-plan.md`、`docs/plans/draft/wave8-final-eval-gov-plan.md`、`docs/reference/compatibility-and-known-issues.md` |
| `mindustry-ai-arena` | `8` / `18` | `3` | **`0`** | `THIRD_PARTY_NOTICES.md`、`docs/indexes/third-party-reference-repos.md`、`docs/reference/compatibility-and-known-issues.md` |
| `Mindustry-Autobuild` | `8` / `18` | `3` | **`0`** | `THIRD_PARTY_NOTICES.md`、`docs/indexes/third-party-reference-repos.md`、`docs/reference/compatibility-and-known-issues.md` |

结论：上述禁复用许可与仓库名称**仅出现在合规声明、治理计划与禁复用红线文档中**，**源码与脚本目录（`bridge-mod/`、`mcp-server/`、`agent-runner/`、`scripts/`、`tools/`）零出现、零混入**。

---

## 六、终态治理自测与构建核验（诚实记录）

### 6.1 本次终审工作树实跑通过项

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `python -B tools/data/doc_sync_common.py --selftest` | **`0`** | 文档同步共用库自测通过 |
| `python -B tools/data/gen_agent_model_policy.py --selftest --check` | **`0`** | 模型策略 Schema 校验与防漂移自测通过 |
| `python -B tools/data/task_dispatch.py --selftest` | **`0`** | 单文件任务派发器自测通过 |
| `python -B tools/data/task_dispatch.py --check --ready --conflicts` | **`0`** | 分片、DAG 与受管看板校验通过，无 `ACTIVE` 写集冲突 |
| 高速全量可达历史审计脚本（临时目录运行后已清理） | **`0`** | 路径自检 `24/24 PASS`、内容自检 `14/14 PASS`、全部 `427` 提交 / `555` 文本 blob 审计完成 |

### 6.2 本次干净隔离工作树未重跑项（不伪报通过）

| 构建 / 验证项 | 状态 | 实测原因与既有依据 |
| --- | --- | --- |
| `gradle -p bridge-mod check jar` | **本次未重跑** | 本干净 worktree 不含 `runtime/jars/server-release.jar`，且当前 shell `PATH` 未包含 `gradle`；既有构建与 `No dependencies` 实测见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) 与 [兼容矩阵](../reference/compatibility-and-known-issues.md) |
| `mcp-server` `npm run typecheck / build / test` | **本次未重跑** | 本干净 worktree 不含 `mcp-server/node_modules/` 与 `dist/`；依赖审计实测（95 runtime + 3 dev 宽松许可）见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) |
| `agent-runner` `npm run build / test` | **本次未重跑** | 本干净 worktree 不含 `agent-runner/node_modules/` 与 `dist/`；依赖审计实测（95 runtime + 3 dev 宽松许可）见 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) |
| `scripts/smoke-test.mjs` | **本次未重跑** | 需备好 `runtime/jars/server-release.jar` 与编译产物 |

---

## 七、“指定正则零命中” vs “人工审阅确认”边界

- **指定正则零命中（自动化证据）**：仅证明在已扫描的 `555` 个可达文本 blob 与 `427` 条提交元数据中，未匹配到第 2.1/2.2 节列明的具体正则模式；**不能**保证不存在未覆盖格式的自有凭据、非英文/口语化隐私描述、或二进制文件（`642` 个含 `\x00` 对象）内嵌的元数据。
- **人工审阅确认（本次已完成范围）**：
  - 已对 `openai_sk` 与 `file_uri` 全部命中项完成来源与语义定性（区分合成测试样本、规则说明字面与仅存在于 `refs/t3/*` 的历史快照）；
  - 已核对 `LICENSE` 为标准 GPL-3.0 全文且禁复用关键字 `non_doc_paths=0`。
- **仍待项目所有者最终人工确认**：
  1. 开源发布前决定如何隔离或清理本地 `refs/t3/orchestration-v2/checkpoints/*`（**严禁**执行 `git push --all` 或 `--mirror`）；
  2. 核清 `schematics-library/` 中三个外部蓝图包（`550w`/`cmdpack`/`pixecoz`）的原始授权，或确认仅保留排除出仓策略并引导用户本地重建；
  3. 开源前复核 `mcp-server` 与 `agent-runner` 发布构建产物的第三方许可证声明汇总；
  4. 确认公开仓名、可见性、`git remote` 与首次推送范围（仅推送已审阅分支）；
  5. 确认 Wave 8 遗留工程待办（`LOG-01-03` 5 类未构造夹具、`PWR-01-02` 断言 `3b`、`CAM-01` 历史波次异常结案口径、以及需真实 LLM 跑通的 Level 4/5 盲测）是否作为已知限制随 README/Release Note 如实披露。
