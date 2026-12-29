import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gradle = process.env.MINDUSTRY_MCP_GRADLE
  ?? "C:\\Users\\Tianjkx\\.gradle\\wrapper\\dists\\gradle-9.8.0-bin\\3m7h6ceboy5k31n8kzwzuxssm\\gradle-9.8.0\\bin\\gradle.bat";
const mindustryJar = process.env.MINDUSTRY_MCP_MINDUSTRY_JAR
  ?? "E:\\!Projects\\MindustryMCP\\runtime\\jars\\server-release.jar";
const args = ["--offline", "--no-daemon", "-p", "bridge-mod", `-PmindustryJar=${mindustryJar}`, "actionThrottleSelfCheck"];
const result = process.platform === "win32"
  ? spawnSync(`"${gradle}" ${args.join(" ")}`, [], {
      shell: true,
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    })
  : spawnSync(gradle, args, { cwd: repoRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });

const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
process.stdout.write(output);
if (result.error) throw result.error;
assert.equal(result.status, 0, `actionThrottleSelfCheck 退出码为 ${result.status}`);
assert.match(output, /ACTION_THROTTLE_SELF_CHECK_OK cases=\d+/);
console.log("ACTION_THROTTLE_VERIFY_OK");
