#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP Agent 模型与号池通告生成及校验工具（DevKit 兼容薄入口）。

说明：
  * 底层校验与渲染统一委托给 `devkit.models.policy`（同时支持 V1 公开示例与 V2 私有号池策略）；
  * 保留原有 CLI 参数（`--policy`/`--output`/`--write`/`--check`/`--selftest`）与默认公开示例路径，
    确保在无 `.local/` 私人配置的开源副本中可直接校验公开脱敏示例。
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import List, Optional

try:
    from devkit.core.io import atomic_write_text_lf, load_json_object
    from devkit.models.policy import (
        CATEGORY_KEYS,
        PROVIDER_KEYS,
        REQUIRED_CATEGORY_IDS,
        TOP_KEYS,
        VALID_POOL_SCOPES,
        render_policy_markdown,
        validate_policy,
    )
except ImportError as exc:
    raise ImportError(
        "未检测到 DevKit（>= 0.4.0）。请先安装 DevKit（例如在 DevKit 仓库目录执行 `python -m pip install -e .`）。"
    ) from exc


TOOLS_DATA_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOLS_DATA_DIR.parent.parent

DEFAULT_POLICY_PATH = Path("schemas/docs/agent-model-policy.example.json")
DEFAULT_OUTPUT_DOC = Path("docs/indexes/agent-model-policy.md")
BROADCAST_KEYS = ("authorityDoc", "callbackConfigPath", "notifyTarget")

__all__ = [
    "TOOLS_DATA_DIR",
    "REPO_ROOT",
    "DEFAULT_POLICY_PATH",
    "DEFAULT_OUTPUT_DOC",
    "REQUIRED_CATEGORY_IDS",
    "VALID_POOL_SCOPES",
    "TOP_KEYS",
    "PROVIDER_KEYS",
    "CATEGORY_KEYS",
    "BROADCAST_KEYS",
    "validate_policy",
    "render_policy_markdown",
    "run_selftest",
    "main",
]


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

    print("OK: gen_agent_model_policy selftest passed (via DevKit).")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="生成与校验 Agent 模型和号池策略通告（DevKit 薄入口）。")
    parser.add_argument("--policy", default=str(DEFAULT_POLICY_PATH), help="策略 JSON 路径")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT_DOC), help="生成通告 Markdown 路径")
    parser.add_argument("--write", action="store_true", help="渲染并原子写入通告文档")
    parser.add_argument("--check", action="store_true", help="校验策略合法性与生成视图一致性")
    parser.add_argument("--selftest", action="store_true", help="运行独立临时沙盒自测")
    args = parser.parse_args(argv)

    if args.selftest:
        rc = run_selftest()
        if rc != 0:
            return rc
        if not args.write and not args.check:
            return 0
    if not args.write and not args.check:
        parser.print_help()
        return 1

    policy_path = _resolve_path(args.policy, REPO_ROOT)
    output_path = _resolve_path(args.output, REPO_ROOT)
    try:
        data = load_json_object(policy_path)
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
