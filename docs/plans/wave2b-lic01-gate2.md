# `LIC-01-01/02` 核销与 Wave 2B 阶段 1 门 2 签核记录

> 类别：附件
> 阶段：草案
> 主文档：draft/wave2b-obs-pwr-act-plan.md
> 签核说明：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者本人明确批准核销 `LIC-01-01/02` 并放行 Wave 2B 阶段 1（`OBS-01-01..03`、`PWR-01-01`、`ACT-01-01` 独立新 Java 文件，零共享文件冲突）并行开工。

## 一、`LIC-01-01/02` 核销与门 2 锚点

<!-- Gate2: LIC-01-01 2c2441bf96e5e0a6d7eda884cebe2fdd6005790f 883975d51792e66a986232a96705b215ea4e15f5cd00ce230310dc27431f4275 -->
<!-- Gate2: LIC-01-02 2c2441bf96e5e0a6d7eda884cebe2fdd6005790f 883975d51792e66a986232a96705b215ea4e15f5cd00ce230310dc27431f4275 -->

说明：`LIC-01-03` 需修改 `mcp-server/src/index.ts` 与 `README.md`，保持 `WAITING_GATE2` 直至 `KNW-01-04` 合入释放共享文件。

## 二、Wave 2B 阶段 1（独立新类）门 2 签核锚点

<!-- Gate2: OBS-01-01 ce4351e7f88251ec86066f1f46afea54e9a99c72 e7e3dbd961278cc4429769492d39f88ef6527c1e9af9d15368ac0ff9a6874e39 -->
<!-- Gate2: OBS-01-02 ce4351e7f88251ec86066f1f46afea54e9a99c72 5768c6437466f14214ea5a54fde2b75693cc0350f9174f1ecd18ec9ce5b19d0b -->
<!-- Gate2: OBS-01-03 ce4351e7f88251ec86066f1f46afea54e9a99c72 23b5a2e8cfd1ae3c3c04dd2035fd972aa68a2c23b2b497857a92d69295ca67b1 -->
<!-- Gate2: PWR-01-01 ce4351e7f88251ec86066f1f46afea54e9a99c72 ccbc3568904f3d011ce38e379cb312bb4865f8e93198df53ceddc6ae72714940 -->
<!-- Gate2: ACT-01-01 ce4351e7f88251ec86066f1f46afea54e9a99c72 cc8ff834b394964279c48116af0e04cc771655dd8c46605a39083c766e30aa24 -->

说明：本签核严格限于 `docs/plans/draft/wave2b-obs-pwr-act-plan.md` 第二节“阶段 1”所列 7 个新增独立 Java 文件；阶段 2 共享文件接线（`SpatialHandlers.java`、`ActionHandlers.java`、`BridgeDispatcher.java`、`MindustryMcpPlugin.java`、`mcp-server/src/index.ts` 与端到端脚本）须另行签核并在 `KNW-01-04` 合入后串行推进。
