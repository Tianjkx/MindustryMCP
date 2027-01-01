#!/usr/bin/env node
import { runPlannerCli } from "../mcp-server/dist/planning/cli.js";

// 可把完整 JSON 回包交给下一步。示例只描述目标与预算，不提供手填施工布局。
const args = process.argv.slice(2);
const result = args.length === 2 && args[0] === "--industrial" && args[1] === "help"
  ? { exitCode: 0, output: { ok: true, result: industrialHelp() } }
  : await runPlannerCli(args);
process.stdout.write(`${JSON.stringify(result.output, null, 2)}\n`);
process.exitCode = result.exitCode;

function industrialHelp() {
  return {
    usage: "node scripts/run-l2-planner.mjs --industrial <动作> --fixture <JSON 文件或 -> [参数]",
    commands: [
      "preview [--live]", "confirm --live --confirm <planDigest>",
      "execute --live --confirm <planDigest> --segment <从零开始的段序号>", "status --live",
      "start-meter --live [--window-mode exact|frame]",
      "get-meter --live --meter-id <编号> [--window-mode exact|frame]",
      "stop-meter --live --meter-id <编号> [--window-mode exact|frame]",
      "verify-meter --meter-id <编号> [--window-mode exact|frame]", "thresholds",
    ],
    example: {
      projectId: "copper-line", planVersion: 1,
      bounds: { x: 0, y: 0, width: 16, height: 12 }, core: { x: 12, y: 5 },
      targets: [{ id: "copper", resourceId: "item:copper", coreFacilityId: "core",
        allowedDrillBlockIds: ["mechanical-drill", "pneumatic-drill"],
        targetRate: { numerator: 1, denominator: 1, unit: "item/s" } }],
      materialBudgets: ["item:copper", "item:graphite"].map(materialId =>
        ({ materialId, limit: { kind: "bounded", value: 100 } })),
      maxAdditionalFootprintTiles: { kind: "bounded", value: 80 },
      search: { mode: "fair_benchmark", segmentSize: 16 },
    },
    thresholdExample: [{ start: 0.25, end: 1802.25, exactTargetRate: { numerator: 1, denominator: 1, unit: "item/s" } }],
    notes: [
      "连接前明确指定隔离桌面局的 MINDUSTRY_MCP_BRIDGE_FILE。离线 preview 需要把原 review.snapshot 放入输入的 snapshot 字段，只能回放。",
      "按实际地图调整范围、核心、目标和预算，重新规划要提高 planVersion。先审查预览返回的 plan、逐边 flowRates 和 review，再明确传入 planDigest。",
      "首次确认使用预览回包。每次 execute 只申请一段。用 status 核对 nextSegment、受理明细及在途队列。",
      "后续 --fixture 传最新完整回包。遇到 UNKNOWN 或 retryAllowed=false 时只用 status 查账，查询失败保留上次回包，切勿改用旧预览重发。",
      "全员完工且队列清空后才能开始计量。默认 exact，frame 需每步显式选定，换模式先按原编号停止。verify-meter 只回放完整计量回包。",
      "ok 只表示命令得到结果。施工检查 receipt.verified，交付检查 assessment.status 与逐窗 deliveries，离线结果不代表实机验收。",
    ],
  };
}
