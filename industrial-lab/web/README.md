# 工业规划实验室 · 双图对照

首批只读工作台用于复查 v1 单次尝试记录。固定候选不能用于判断搜索优劣。演示是离线机制题，硅成品入核未知。网页没有施工、复跑、取消或写回接口。

## 准备和启动

从仓库根用 MSI PowerShell 7 运行。开发基准 Node 24.21.0、npm 11.19.0。仅演示和集成测试需要父包的正式算法构建依赖。若本工作树没有安装父包依赖，在当前终端设置 INDUSTRIAL_LAB_DEPS 指向已核对的 mcp-server/node_modules。缺件时先修复前提，不自动安装。已有锁文件时使用下列命令。

~~~powershell
npm.cmd --prefix industrial-lab/web ci --ignore-scripts
npm.cmd --prefix industrial-lab/web run build
npm.cmd --prefix industrial-lab/web run demo
~~~

演示新建工作树外唯一临时目录，执行 prepare 与 verify，不选择日常构建。四题命中后打开本机页面。只在本机交互终端使用启动链接，勿复制到日志。链接片段包含会话凭据，打开后立即清除，刷新需要原链接。Ctrl+C 关闭服务，演示数据保留。用演示输出的完整命令重新查看，或指定现有数据根与批次。

~~~powershell
npm.cmd --prefix industrial-lab/web start -- --home '<工作树外数据根>' --batch '<24位小写十六进制编号>'
~~~

可附加 --baseline 指定同根基准批次。未给 --home 时依次使用 INDUSTRIAL_LAB_HOME 和父包平台默认位置。无数据时可输入编号或另跑演示。只读入口不建目录，不扫描全库，不依赖历史构建。复制复跑命令后手动执行才会写入派生批次，需要原构建。服务端仅绑定回环随机端口。403 请重新打开链接，404 核对数据根，409 等待进度更新，422 请核对清单、状态与原件。单题损坏保留总分母。异常时停止服务，退回原 CLI、JSON 和 Markdown 报告，不清理原件。

## 本人验收

1. 打开铜线正反例，左侧分配 3+3、送达 6、铜 14、16 格。右侧点击 (12,6) 应见意向 6、容量 4、分配 4。点北侧气钻看路径经 (12,9) 南行后转东。右侧缺 1、铜 13、15 格。点击下方物流成本和差异项定位，展开原始读数查字段及路径。
2. 切到硅线，点机组 2，核对右侧供煤 0.3、缺 0.2、稳定出力 0 和 INSUFFICIENT_COAL。接收实例 4 个，共用炉，物流去重铜 37、42 格，独立节点另占 1 格，全案造价未知。双侧离线入核未知。
3. 左键点选，拖动平移，滚轮在指针处缩放，Shift 拖动框选，Esc 清空。检查跨界整座费用、选区进出、逐格证据和坐标联动。条件不同不可作版本回归。手动配对只在本次查看生效。异常筛选不改分母。
4. 用独立副本分别查无构建、单题损坏 3/4、清单损坏仅诊断。停止再打开原批，确认无新增。保存截图与实际读数，经本人明确放行再合入。实机建造、预热、连续窗口交付和联产均另行验收。

## 自动验证

各行检查退出码，非零停止。可用 BEN_EVIDENCE 指定工作树外独占证据目录，默认使用系统临时目录。Playwright 仅使用已装 Edge 独立配置，不下载浏览器。测试用正式 CLI 生成隔离四题，清理本次临时副本。性能脚本需要独占前台，保留原显示缩放。

~~~powershell
npm.cmd --prefix industrial-lab/web test
npm.cmd --prefix industrial-lab/web run test:browser -- --channel msedge
npm.cmd --prefix industrial-lab/web run perf -- --channel msedge --seed 93098
~~~

五份 Node 测试覆盖批次一致性、对账、坐标、校验、复跑和服务边界。浏览器测试阻止非本源请求，用鼠标验证双图和旧档。性能用合成性能样本经过正式投影和绘制，测试进程拦截请求，不对日常服务开放。每组预热 5 秒，每轮按动画帧发送指针移动和滚轮事件，分别采集左右实际绘制结束时间。点选用鼠标输入至双图完成后的下一帧作延迟代理。每组 3 轮，每轮每类操作至少 10 秒、100 次点选，最近秩 P95 分别不得超过 20 和 100 毫秒。每组切换 30 次，检查内存、监听和画布，退出检查子进程。512 方图只摸底。报告和原始序列保存在打印的证据目录。

## 第三方依赖

来源为 npm 官方 registry，精确版本和完整性见 package-lock.json。运行时 Konva 10.14.0 与 Preact 11.3.0 均为 MIT。开发用 Vite 8.4.6 为 MIT，Playwright 1.66.1 为 Apache-2.0。含可选平台包共 46 项，MIT 29、MPL-2.0 12（仅构建工具 Lightning CSS 系列）、Apache-2.0 3、ISC 1、BSD-3-Clause 1。唯一带安装脚本的锁项为 macOS 可选 fsevents，所有安装禁用脚本。未捆绑浏览器。对外分发前复核发布产物及第三方声明。

Preact Copyright (c) 2015-present Jason Miller
MIT License

Original work Copyright (C) 2011 - 2013 by Eric Rowell (KineticJS)
Modified work Copyright (C) 2014 - present by Anton Lavrenov (Konva)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
