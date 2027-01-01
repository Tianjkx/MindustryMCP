#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""项目 Agent 会话与子代理模型号池策略生成与防漂移校验器（Python 3.8+ 兼容）。

职责：
  * 校验模型策略 JSON（默认为公开脱敏示例 schemas/docs/agent-model-policy.example.json，
    可通过 --policy .local/agent-model-policy.json 校验本地私人配置）；
  * --write    ：确定性渲染只读通告 Markdown（UTF-8 无 BOM + LF，原子写）；
  * --check    ：校验真源合法性与生成视图一致性（有漂移返回 1，fail-closed）；
  * --selftest ：在独立临时沙盒内校验正反例，不触碰真实仓库及 .local/。
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

TOOLS_DATA_DIR = Path(__file__).resolve().parent
if str(TOOLS_DATA_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DATA_DIR))

from doc_sync_common import REPO_ROOT, atomic_write_text_lf, load_json_object  # noqa: E402

DEFAULT_POLICY_PATH = Path("schemas/docs/agent-model-policy.example.json")
DEFAULT_OUTPUT_DOC = Path("docs/indexes/agent-model-policy.md")

REQUIRED_CATEGORY_IDS = ("ordinary", "complex", "readonly_review")
VALID_POOL_SCOPES = ("single", "series", "all")
TOP_KEYS = (
    "version",
    "lastUpdated",
    "generatedHeader",
    "providers",
    "poolScopes",
    "categories",
    "broadcastRule",
)
PROVIDER_KEYS = (
    "providerInstanceId",
    "driverKind",
    "displayName",
    "series",
    "enabled",
    "models",
    "defaultOptions",
    "notes",
)
CATEGORY_KEYS = (
    "id",
    "name",
    "summary",
    "boundaryExamples",
    "poolScope",
    "providerIds",
    "model",
    "options",
    "fallbackNote",
)
BROADCAST_KEYS = ("authorityDoc", "callbackConfigPath", "notifyTarget")


def _escape_cell(text: str) -> str:
    collapsed = " ".join(str(text).replace("\r\n", "\n").splitlines()).strip()
    return collapsed.replace("|", "\\|")


def _format_options_compact(options: Dict[str, Any]) -> str:
    if not options:
        return "（无）"
    return ", ".join(f"{k}={options[k]}" for k in sorted(options.keys()))


def _require_exact_keys(obj: Dict[str, Any], required: tuple, optional: tuple, ctx: str) -> None:
    keys = set(obj.keys())
    req = set(required)
    allowed = req | set(optional)
    missing = sorted(req - keys)
    extra = sorted(keys - allowed)
    if missing:
        raise ValueError(f"{ctx} 缺少必填字段：{missing}")
    if extra:
        raise ValueError(f"{ctx} 存在未允许字段：{extra}")


def validate_policy(data: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """强校验模型策略结构与语义，返回 providerInstanceId -> provider 映射。"""
    _require_exact_keys(data, TOP_KEYS, (), "policy")
    if not isinstance(data["version"], int) or isinstance(data["version"], bool) or data["version"] < 1:
        raise ValueError("policy.version 必须为 >= 1 的整数")
    last_updated = data["lastUpdated"]
    if not isinstance(last_updated, str) or len(last_updated) != 10:
        raise ValueError("policy.lastUpdated 必须为 YYYY-MM-DD 静态日期字符串")
    if not isinstance(data["generatedHeader"], str) or not data["generatedHeader"].strip():
        raise ValueError("policy.generatedHeader 必须为非空字符串")

    providers_raw = data["providers"]
    if not isinstance(providers_raw, list) or not providers_raw:
        raise ValueError("policy.providers 必须为非空数组")
    provider_map: Dict[str, Dict[str, Any]] = {}
    for idx, p in enumerate(providers_raw):
        if not isinstance(p, dict):
            raise ValueError(f"providers[{idx}] 必须为对象")
        _require_exact_keys(p, PROVIDER_KEYS, (), f"providers[{idx}]")
        pid = p["providerInstanceId"]
        if not isinstance(pid, str) or not pid.strip():
            raise ValueError(f"providers[{idx}].providerInstanceId 必须为非空字符串")
        if pid in provider_map:
            raise ValueError(f"重复的 providerInstanceId：{pid}")
        if not isinstance(p["enabled"], bool):
            raise ValueError(f"providers[{idx}].enabled 必须为布尔值")
        if not isinstance(p["models"], list) or not all(isinstance(m, str) and m for m in p["models"]):
            raise ValueError(f"providers[{idx}].models 必须为非空字符串数组")
        if not isinstance(p["defaultOptions"], dict) or not all(
            isinstance(k, str) and isinstance(v, str) for k, v in p["defaultOptions"].items()
        ):
            raise ValueError(f"providers[{idx}].defaultOptions 必须为 string->string 对象")
        provider_map[pid] = p

    pool_scopes = data["poolScopes"]
    if not isinstance(pool_scopes, dict):
        raise ValueError("policy.poolScopes 必须为对象")
    _require_exact_keys(pool_scopes, VALID_POOL_SCOPES, (), "policy.poolScopes")

    categories = data["categories"]
    if not isinstance(categories, list) or len(categories) < 3:
        raise ValueError("policy.categories 至少包含 3 个类别")
    seen_cats = set()
    for idx, c in enumerate(categories):
        if not isinstance(c, dict):
            raise ValueError(f"categories[{idx}] 必须为对象")
        _require_exact_keys(c, CATEGORY_KEYS, ("series",), f"categories[{idx}]")
        cid = c["id"]
        if cid not in REQUIRED_CATEGORY_IDS:
            raise ValueError(f"categories[{idx}].id 非法：{cid}")
        if cid in seen_cats:
            raise ValueError(f"重复的任务类别：{cid}")
        seen_cats.add(cid)

        scope = c["poolScope"]
        if scope not in VALID_POOL_SCOPES:
            raise ValueError(f"categories[{idx}].poolScope 非法：{scope}")
        pids = c["providerIds"]
        if not isinstance(pids, list) or not pids:
            raise ValueError(f"categories[{idx}].providerIds 必须为非空数组")
        if len(pids) != len(set(pids)):
            raise ValueError(f"categories[{idx}].providerIds 存在重复项：{pids}")
        if scope == "single" and len(pids) != 1:
            raise ValueError(f"categories[{idx}] poolScope=single 时 providerIds 长度必须为 1")
        if scope == "series":
            series_name = c.get("series")
            if not isinstance(series_name, str) or not series_name.strip():
                raise ValueError(f"categories[{idx}] poolScope=series 时必须填写 series")
            enabled_in_series = {
                pid for pid, info in provider_map.items()
                if info["enabled"] and info["series"] == series_name
            }
            for pid in pids:
                if pid not in enabled_in_series:
                    raise ValueError(
                        f"categories[{idx}] 账号 {pid!r} 不属于已启用的 series {series_name!r}"
                    )
        if scope == "all":
            enabled_all = {pid for pid, info in provider_map.items() if info["enabled"]}
            for pid in pids:
                if pid not in enabled_all:
                    raise ValueError(f"categories[{idx}] 账号 {pid!r} 不存在或未启用")

        model = c["model"]
        for pid in pids:
            info = provider_map.get(pid)
            if info is None:
                raise ValueError(f"categories[{idx}] 引用未知账号：{pid}")
            if not info["enabled"]:
                raise ValueError(f"categories[{idx}] 引用了已禁用账号：{pid}")
            if model not in info["models"]:
                raise ValueError(f"categories[{idx}] 账号 {pid!r} 不支持模型 {model!r}")

        opts = c["options"]
        if not isinstance(opts, dict) or not opts or not all(
            isinstance(k, str) and isinstance(v, str) for k, v in opts.items()
        ):
            raise ValueError(f"categories[{idx}].options 必须为非空 string->string 对象")

    if seen_cats != set(REQUIRED_CATEGORY_IDS):
        raise ValueError(f"policy.categories 必须完整覆盖 {sorted(REQUIRED_CATEGORY_IDS)}")

    br = data["broadcastRule"]
    if not isinstance(br, dict):
        raise ValueError("policy.broadcastRule 必须为对象")
    _require_exact_keys(br, BROADCAST_KEYS, (), "policy.broadcastRule")
    return provider_map


def render_policy_markdown(data: Dict[str, Any], provider_map: Dict[str, Dict[str, Any]]) -> str:
    """确定性渲染只读通告 Markdown（不含动态运行期日期）。"""
    enabled_count = sum(1 for p in provider_map.values() if p["enabled"])
    lines: List[str] = [
        "# 项目 Agent 会话与子代理模型通告",
        "",
        "> 类别：索引",
        "> 阶段：现行",
        f"> 最后更新：{data['lastUpdated']}",
        "> 维护说明：本页为自动生成的只读视图，严禁手改。公开仓库仅存放脱敏示例；个人真实账号池请写入被 `.gitignore` 忽略的 `.local/agent-model-policy.json`，再运行 `python -B tools/data/gen_agent_model_policy.py --policy .local/agent-model-policy.json --output .local/agent-model-policy.md --write`。",
        "",
        data["generatedHeader"],
        "",
        "## 一、当前任务分级摘要",
        "",
        f"当前配置 **{len(data['categories'])}** 类任务分级、登记 **{len(provider_map)}** 个供应商实例（启用 **{enabled_count}** 个）：",
        "",
    ]
    for c in data["categories"]:
        scope = c["poolScope"]
        series_part = f" · 系列 `{c['series']}`" if scope == "series" else ""
        providers_str = ", ".join(f"`{pid}`" for pid in c["providerIds"])
        opts_str = _format_options_compact(c["options"])
        lines.append(
            f"- **{c['name']}（`{c['id']}`）**：号池范围 `{scope}`{series_part} → {providers_str} ｜ 模型 `{c['model']}` ｜ 参数 `{opts_str}`"
        )

    lines.extend([
        "",
        "## 二、任务类别边界与回退红线",
        "",
        "| 类别 | 适用范围 | 号池范围 | 账号池 | 模型 ID | 固定 `options` | 基础边界举例 |",
        "|---|---|---|---|---|---|---|",
    ])
    for c in data["categories"]:
        examples = "<br>".join(f"· {_escape_cell(item)}" for item in c["boundaryExamples"])
        pids = "、".join(f"`{pid}`" for pid in c["providerIds"])
        scope_cell = f"`{c['poolScope']}`" + (f" (`{c['series']}`)" if c["poolScope"] == "series" else "")
        lines.append(
            f"| **{c['name']}** (`{c['id']}`) | {_escape_cell(c['summary'])} | {scope_cell} | {pids} | `{c['model']}` | `{_format_options_compact(c['options'])}` | {examples} |"
        )

    lines.extend(["", "### 不可静默降级红线", ""])
    for c in data["categories"]:
        lines.append(f"- **{c['name']}**：{c['fallbackNote']}")

    lines.extend([
        "",
        "## 三、号池范围模式",
        "",
    ])
    for scope_key in VALID_POOL_SCOPES:
        lines.append(f"- **`{scope_key}`**：{data['poolScopes'][scope_key]}")

    lines.extend([
        "",
        "## 四、供应商目录",
        "",
        "| `providerInstanceId` | 展示名称 | 驱动 | 所属 `series` | 状态 | 默认选项 | 说明 |",
        "|---|---|---|---|---|---|---|",
    ])
    for p in data["providers"]:
        status = "✅ 启用" if p["enabled"] else "⛔ 已禁用"
        lines.append(
            f"| `{p['providerInstanceId']}` | {_escape_cell(p['displayName'])} | `{p['driverKind']}` | `{p['series']}` | {status} | `{_format_options_compact(p['defaultOptions'])}` | {_escape_cell(p['notes'])} |"
        )

    br = data["broadcastRule"]
    lines.extend([
        "",
        "## 五、通告与回传配置",
        "",
        f"- **权威通告路径**：`{br['authorityDoc']}`",
        f"- **主控回传配置**：`{br['callbackConfigPath']}`（真实 UUID 仅存本机忽略文件，不进公开仓库）",
        f"- **同步要求**：{br['notifyTarget']}",
        "",
    ])
    return "\n".join(lines)


def _resolve_path(raw: str, base_root: Path) -> Path:
    p = Path(raw)
    return p if p.is_absolute() else (base_root / p)


def run_selftest() -> int:
    """在独立临时沙盒内验证正反例，绝不触碰真实仓库及 .local/。"""
    example_data = load_json_object(REPO_ROOT / DEFAULT_POLICY_PATH)
    with tempfile.TemporaryDirectory() as tmpdir:
        base = Path(tmpdir)
        policy_file = base / "policy.json"
        output_file = base / "policy.md"
        policy_file.write_text(json.dumps(example_data, ensure_ascii=False, indent=2), encoding="utf-8")

        # 正例：--write 后 --check 必过，重复 --write 幂等
        assert main(["--policy", str(policy_file), "--output", str(output_file), "--write"]) == 0
        assert main(["--policy", str(policy_file), "--output", str(output_file), "--check"]) == 0
        first_bytes = output_file.read_bytes()
        assert main(["--policy", str(policy_file), "--output", str(output_file), "--write"]) == 0
        assert output_file.read_bytes() == first_bytes

        # 反例 1：输出被篡改漂移，--check 必须非零退出
        output_file.write_bytes(first_bytes + b"\ndrift\n")
        assert main(["--policy", str(policy_file), "--output", str(output_file), "--check"]) != 0

        # 反例 2：策略引用已禁用账号，必须 fail-closed
        bad_disabled = json.loads(json.dumps(example_data))
        bad_disabled["categories"][0]["providerIds"] = ["example_disabled_provider"]
        bad_disabled_file = base / "bad_disabled.json"
        bad_disabled_file.write_text(json.dumps(bad_disabled), encoding="utf-8")
        assert main(["--policy", str(bad_disabled_file), "--output", str(output_file), "--check"]) != 0

        # 反例 3：single 模式下填 2 个账号，必须 fail-closed
        bad_single = json.loads(json.dumps(example_data))
        bad_single["categories"][2]["providerIds"] = ["example_review_provider", "example_primary_codex"]
        bad_single_file = base / "bad_single.json"
        bad_single_file.write_text(json.dumps(bad_single), encoding="utf-8")
        assert main(["--policy", str(bad_single_file), "--output", str(output_file), "--check"]) != 0

        # 反例 4：策略引用不存在的模型，必须 fail-closed
        bad_model = json.loads(json.dumps(example_data))
        bad_model["categories"][0]["model"] = "non-existent-model"
        bad_model_file = base / "bad_model.json"
        bad_model_file.write_text(json.dumps(bad_model), encoding="utf-8")
        assert main(["--policy", str(bad_model_file), "--output", str(output_file), "--check"]) != 0

        # 反例 5：缺失策略文件 / 非法路径，必须 fail-closed
        assert main(["--policy", str(base / "missing.json"), "--output", str(output_file), "--check"]) != 0

    print("OK: gen_agent_model_policy selftest passed.")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="生成与校验 Agent 模型和号池策略通告。")
    parser.add_argument("--policy", default=str(DEFAULT_POLICY_PATH), help="策略 JSON 路径")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT_DOC), help="生成通告 Markdown 路径")
    parser.add_argument("--write", action="store_true", help="渲染并原子写入通告文档")
    parser.add_argument("--check", action="store_true", help="校验策略合法性与生成视图一致性")
    parser.add_argument("--selftest", action="store_true", help="运行独立临时沙盒自测")
    args = parser.parse_args(argv)

    if args.selftest:
        return run_selftest()
    if not args.write and not args.check:
        parser.print_help()
        return 1

    policy_path = _resolve_path(args.policy, REPO_ROOT)
    output_path = _resolve_path(args.output, REPO_ROOT)
    try:
        data = load_json_object(policy_path)
        if data.get("version") == 2:
            # 只在使用 V2 私有策略时加载通用实现，V1 及公开示例仍可独立校验。
            try:
                from devkit import model_policy, model_v2  # noqa: F401
            except ImportError as exc:
                raise RuntimeError("V2 策略需要支持模型管理 V2 的 DevKit") from exc
            rendered = model_policy.render_policy_markdown(data, model_policy.validate_policy(data))
        else:
            provider_map = validate_policy(data)
            rendered = render_policy_markdown(data, provider_map)
    except Exception as exc:
        print(f"ERROR: 模型策略校验失败 ({policy_path}): {exc}", file=sys.stderr)
        return 1

    if args.write:
        changed = atomic_write_text_lf(output_path, rendered)
        state = "已更新" if changed else "无变化"
        print(f"OK: {output_path} {state}")
    if args.check:
        if not output_path.is_file():
            print(f"ERROR: 缺少生成通告文档：{output_path}（请先运行 --write）", file=sys.stderr)
            return 1
        actual = output_path.read_text(encoding="utf-8").replace("\r\n", "\n").replace("\r", "\n")
        expected = rendered.replace("\r\n", "\n").replace("\r", "\n")
        if not expected.endswith("\n"):
            expected += "\n"
        if actual != expected:
            print(f"ERROR: 通告文档已与真源漂移：{output_path}（请先运行 --write）", file=sys.stderr)
            return 1
        print(f"OK: 模型策略校验与防漂移检查通过：{output_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
