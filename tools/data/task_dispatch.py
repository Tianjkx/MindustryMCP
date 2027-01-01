#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 任务派发总账校验与串行登记工具（DevKit 兼容薄入口）。

说明：
  * 底层分片校验、DAG 环检、整文件互斥、门 2 Git 锚点核验、排他锁与受管看板刷新统一委托给
    `devkit.dispatch.engine`，并由根目录 `.devkit.json` 声明 11 域分片与环境变量；
  * 完整保留原有 CLI 参数（`--root`/`--authority`/`--proposal`/`--write`/`--check`/`--ready`/
    `--conflicts`/`--packet`/`--done-proposal`/`--claim`/`--done`/`--selftest`）与模块公开符号。
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import List, Optional

try:
    from devkit.core.io import normalize_rel_path as normalize_ref_path
    from devkit.core.io import path_conflict_key
    from devkit.dispatch.engine import (
        CARD_STATES,
        GATE_STATUSES,
        WRITE_MODES,
        WRITE_RESULTS,
        DispatchError,
        GitRepo,
        Snapshot,
        authority_lock,
        main as _devkit_dispatch_main,
        normalize_writeset,
        run_selftest,
        shard_fingerprint,
        writeset_digest,
    )
except ImportError as exc:
    raise ImportError(
        "未检测到 DevKit（>= 0.4.0）。请先安装 DevKit（例如在 DevKit 仓库目录执行 `python -m pip install -e .`）。"
    ) from exc


TOOLS_DATA_DIR = Path(__file__).resolve().parent
TOOLS_DIR = TOOLS_DATA_DIR.parent
REPO_ROOT = TOOLS_DIR.parent

DISPATCH_REL = Path("docs/plans/dispatch")
README_REL = Path("docs/plans/README.md")
SCHEMA_NAME = "dispatch.schema.json"
BOARD_BLOCK_ID = "task-dispatch"

SETS = ("GOV", "LIC", "BRG", "KNW", "OBS", "LOG", "PWR", "CMP", "ACT", "CAM", "BEN")
BASE_ENV = "MINDUSTRYMCP_DISPATCH_BASE"
STATE_HOME_ENV = "MINDUSTRYMCP_DISPATCH_STATE_HOME"

__all__ = [
    "TOOLS_DATA_DIR",
    "TOOLS_DIR",
    "REPO_ROOT",
    "DISPATCH_REL",
    "README_REL",
    "SCHEMA_NAME",
    "BOARD_BLOCK_ID",
    "SETS",
    "BASE_ENV",
    "STATE_HOME_ENV",
    "GATE_STATUSES",
    "CARD_STATES",
    "WRITE_MODES",
    "WRITE_RESULTS",
    "DispatchError",
    "normalize_ref_path",
    "path_conflict_key",
    "normalize_writeset",
    "writeset_digest",
    "shard_fingerprint",
    "GitRepo",
    "Snapshot",
    "authority_lock",
    "run_selftest",
    "main",
]


def _has_root_arg(args: List[str]) -> bool:
    for item in args:
        if item == "--root" or item.startswith("--root="):
            return True
    return False


def main(argv: Optional[List[str]] = None) -> int:
    raw_args = list(sys.argv[1:] if argv is None else argv)
    # 保持原脚本默认面向本仓库根目录的行为（避免从外部目录调用时误指向当前 cwd）
    if not _has_root_arg(raw_args) and "--selftest" not in raw_args and "-h" not in raw_args and "--help" not in raw_args:
        raw_args = ["--root", str(REPO_ROOT), *raw_args]
    return _devkit_dispatch_main(raw_args)


if __name__ == "__main__":
    sys.exit(main())
