# `KNW-01-04` 实施计划（`get_production_chain` 接线与星球矿层分类精度修正）

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 维护说明：本计划覆盖 `KNW-01-04` 单卡实施边界；门 2 机器记录见独立签核附件 `docs/plans/wave1-wave2a-gate2.md`。

## 一、目标

1. 将已合入 `main`（`87cd994`）的 `mindustrymcp.knowledge.*` 知识核心正式接入 Bridge 与 MCP 工具 **`get_production_chain`**（保留既有 `get_content_info` 原样不动）。
2. 修正当前 `VanillaKnowledgeProvider` 按 `item.hardness <= drill.tier` 跨星球匹配导致 Erekir 钻头挂到 Serpulo 矿物、`graphite` 在 Serpulo 下被误标为 `raw_material`、`silicon` 分类失真的问题；改为结合官方 `Floor` 矿层/墙矿与 `envEnabled` 环境过滤，并显式返回 `planetScope`。
3. 提供无硬编码绝对路径、支持自定义端口的端到端契约校验脚本 `scripts/verify-knowledge-contract.mjs`。

## 二、ExactWriteSet（7 项，整文件互斥）

- `Existing/update`:
  - `bridge-mod/src/main/java/mindustrymcp/knowledge/VanillaKnowledgeProvider.java`
  - `bridge-mod/src/main/java/mindustrymcp/knowledge/ResourceClassifier.java`
  - `bridge-mod/src/main/java/mindustrymcp/knowledge/KnowledgeSelfCheck.java`
  - `bridge-mod/src/main/java/mindustrymcp/MindustryMcpPlugin.java`
  - `mcp-server/src/index.ts`
- `New/create`:
  - `bridge-mod/src/main/java/mindustrymcp/KnowledgeHandlers.java`
  - `scripts/verify-knowledge-contract.mjs`

## 三、验收判据

1. Gradle 9.8.0 `compileJava jar`（Java 17）退出码 `0`。
2. `mindustrymcp.knowledge.KnowledgeSelfCheck` 退出码 `0`，覆盖 Serpulo / Erekir 视角下 18 种核心资源分类断言（Serpulo 下 `graphite` 为 `primary_product`）。
3. `mcp-server`：`npm run typecheck`、`npm run build`、`npm test` 全部退出码 `0`（合入后主控独立复测）。
4. `node scripts/verify-knowledge-contract.mjs`（使用 `MINDUSTRY_GAME_PORT` 避开 `6567`）端到端验证 18 种核心资源、未知字段非 `0` 与 `cycle`/`truncated` 字段结构（合入后主控独立复测）。
5. 暂存路径严格命中上述 7 项、`git diff --cached --check` 与隐私扫描零命中。
