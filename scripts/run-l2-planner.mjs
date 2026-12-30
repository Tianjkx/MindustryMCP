#!/usr/bin/env node
import { runPlannerCli } from "../mcp-server/dist/planning/cli.js";

const result = await runPlannerCli(process.argv.slice(2));
process.stdout.write(`${JSON.stringify(result.output, null, 2)}\n`);
process.exitCode = result.exitCode;
