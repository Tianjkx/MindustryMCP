# Industrial Lab 四线候选分析与物流诊断 A 段门 2 实施签核

> 类别：附件
> 阶段：门 1 独立只读评审稿
> 主文档：draft/industrial-lab-visual-analysis.md
> 说明：实施决议
> 日期：2027-01-01
> 依据：[BQ-108 第二轮通过稿](draft/industrial-lab-visual-analysis.md)，计划 blob `56ffc13c3692399b88fa8667f96cd9acb3102660`。

## BEN-26

项目所有者签核 A 段，分配 BEN-26-01。依赖已完成的 BEN-05-02 与 BEN-06-01。仅消费已落盘的 J09 只读样本，无需提前合入 BEN-25-01。按计划第 2 节 A 表仅新增十件，以 `industrial-lab/web/` 为根。

- `server/analysis-records.mjs`、`server/analysis-model.mjs`
- `src/analysis/frontier.mjs`、`src/analysis/flow.mjs`、`src/analysis/plot.jsx`、`src/analysis/panel.jsx`、`src/analysis/analysis.css`
- `test/analysis-records.test.mjs`、`test/analysis.test.mjs`、`test/analysis-panel.mjs`

<!-- Gate2: BEN-26-01 56ffc13c3692399b88fa8667f96cd9acb3102660 96ca56efa07d0d68c22e05653e83b507e9e1d28eaad051d71691ca3206300f55 -->

主控本地提交通过稿、本决议、BEN 分片与生成看板，串行登记领取。在独立工作树执行 V01 至 V05、V07 中 A 段静态测试和 V08。允许在本树依原锁离线禁脚本准备依赖，构建独占的 `industrial-lab/web/dist`，用独占临时数据根执行旧 smoke 回归。使用已安装的 Edge 和独占浏览器配置进行交互、性能测试和本人检查。仅分析 J09 父批、子批与独立基准的只读副本。损坏测试须再复制。保留原件与副本首尾摘要、运行命令与退出码、失败原件、计时序列、截图和验收报告于仓外。仅清理本段独占的依赖、构建输出、隔离运行目录与浏览器配置，保留本人检查所需环境至交接完成。

任务分支本地提交后协调单个本人检查窗口。只读面板使用测试装配。禁止联网、修改原件或求解器、运行新四线搜索、启动游戏、修改锁文件、合入或推送。B 段日常网页入口和动画另签。项目所有者本人亲测放行前不核销。
