# Wave 3 收尾实施计划（`LOG-01-02` + `KNW-02-03` + `CAM-01-03`）

> 类别：计划
> 阶段：施行
> 最后更新：2026-12-28
> 裁决来源：项目所有者签核并行放行 Wave 3 收尾 3 张零冲突卡。

## 逐卡 ExactWriteSet（物理零重叠）

1. **`LOG-01-02`（6 类物流异常检测与 `SmartPlannerHandlers` 委派）**：
   - `New/create`: `bridge-mod/src/main/java/mindustrymcp/LogisticsInspector.java`
   - `Existing/update`: `bridge-mod/src/main/java/mindustrymcp/SmartPlannerHandlers.java`
2. **`KNW-02-03`（TMI 5 类兼容性回归自检与 Gradle `check` 挂载）**：
   - `New/create`: `bridge-mod/src/test/java/mindustrymcp/knowledge/TmiKnowledgeProviderSelfCheck.java`
   - `Existing/update`: `bridge-mod/build.gradle.kts`
3. **`CAM-01-03`（战役与回档隔离回归测试套件）**：
   - `New/create`: `scripts/cam-01-regression.mjs`
