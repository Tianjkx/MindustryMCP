#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 任务派发总账校验与串行登记工具（DevKit 兼容薄入口）。

说明：
  * 底层分片校验、DAG 环检、整文件互斥、门 2 Git 锚点核验、排他锁与受管看板刷新统一委托给
    `devkit.dispatch.engine`，并由根目录 `.devkit.json` 声明 11 域分片与环境变量；
  * 完整保留原有 CLI 参数（`--root`/`--authority`/`--proposal`/`--write`/`--check`/`--ready`/
    `--conflicts`/`--packet`/`--done-proposal`/`--claim`/`--done`/`--selftest`）与全部公开符号；
  * 严格遵循 `docs/plans/dispatch/dispatch.schema.json` 时区格式契约（仅允许 `Z` 或带冒号的
    `±HH:MM`，拒绝无冒号的 `±HHMM`），同步覆写本进程内 `devkit.dispatch.engine.ISO_TZ_RE`；
  * 三种写操作仅允许在本脚本所属权威工作树执行。DevKit 负责兼容旧锁，旧版无锁写者须停用。
"""

from __future__ import annotations

import argparse
import contextlib
import os
import re
import sys
from pathlib import Path
from typing import Iterator, List, Optional

try:
    import devkit.dispatch.engine as _devkit_engine
    from devkit.core.io import normalize_rel_path as normalize_ref_path
    from devkit.core.io import path_conflict_key
    from devkit.dispatch.engine import (
        CARD_STATES,
        GATE2_MARKER_RE,
        GATE_STATUSES,
        HEX40_64_RE,
        HEX40_RE,
        HEX64_RE,
        WRITE_MODES,
        WRITE_RESULTS,
        DispatchError,
        GitRepo,
        Snapshot,
        adapter_state_lock,
        build_parser as _devkit_build_parser,
        normalize_writeset,
        run_adapter_args,
        run_selftest,
        shard_fingerprint,
        writeset_digest,
    )
except ImportError as exc:
    raise ImportError(
        "缺少支持受控适配器的 DevKit，请按 AGENTS.md 安装指定提交。请先安装 DevKit（例如在 DevKit 仓库目录执行 `python -m pip install -e .`）。"
    ) from exc

# 严格遵循 docs/plans/dispatch/dispatch.schema.json 的 startedAt 正则（仅接受 Z 或带冒号的 ±HH:MM）
ISO_TZ_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$")
# 同步收紧当前进程内 DevKit 引擎的时区校验正则，避免无冒号偏移量（如 +0800）被放行
_devkit_engine.ISO_TZ_RE = ISO_TZ_RE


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
LOCK_MARKER = b"mindustrymcp-task-dispatch-lock-v1\n"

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
    "LOCK_MARKER",
    "GATE_STATUSES",
    "CARD_STATES",
    "WRITE_MODES",
    "WRITE_RESULTS",
    "HEX40_RE",
    "HEX40_64_RE",
    "HEX64_RE",
    "ISO_TZ_RE",
    "GATE2_MARKER_RE",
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


def _legacy_state_dir() -> Path:
    """返回与原版脚本逐字一致的默认排他锁目录（仅在未设置 STATE_HOME_ENV 时使用）。"""
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / "MindustryMCP" / "dispatch"
    xdg = os.environ.get("XDG_STATE_HOME") or str(Path.home() / ".local" / "state")
    return Path(xdg) / "mindustrymcp" / "dispatch"


@contextlib.contextmanager
def authority_lock(
    authority_root: Path,
    project_id: str = "MindustryMCP",
    state_home_env: str = STATE_HOME_ENV,
) -> Iterator[None]:
    """针对权威集成工作树获取独占排他文件锁（同时兼容旧 1 参调用与 DevKit 3 参调用）。

    当 `state_home_env` 已显式指定时，新旧路径指向同一锁文件，仅加锁一次避免重入；
    当未显式指定时，按固定顺序先持旧路径锁再持 DevKit 锁，确保过渡期并存旧工作树时零穿透。
    """
    # 项目只声明旧路径和标记，互斥、魔数兼容及异常释放全部由 DevKit 负责。
    with adapter_state_lock(authority_root, project_id, state_home_env, _legacy_state_dir(), LOCK_MARKER):
        yield


_UNIQUE_VALUE_OPTIONS = (
    "--root",
    "--config",
    "--authority",
    "--proposal",
    "--claim",
    "--done",
)


def _reject_duplicate_options(args: List[str]) -> Optional[str]:
    """在 argparse 解析前拒绝重复指定关键值选项，避免最后一次覆盖造成锁目标歧义。"""
    seen = set()
    idx = 0
    while idx < len(args):
        token = args[idx]
        if token == "--":
            break
        opt_name: Optional[str] = None
        if token in _UNIQUE_VALUE_OPTIONS:
            opt_name = token
            idx += 2  # 跳过选项值，避免把值误判为选项
        else:
            for candidate in _UNIQUE_VALUE_OPTIONS:
                if token.startswith(candidate + "="):
                    opt_name = candidate
                    break
            idx += 1
        if opt_name is not None:
            if opt_name in seen:
                return f"参数 {opt_name} 不允许重复指定（避免加锁目标与执行参数歧义）"
            seen.add(opt_name)
    return None


def _build_strict_parser() -> argparse.ArgumentParser:
    """构建禁用参数缩写的严格解析器，并保留默认指向本仓库根目录的行为。"""
    parser = argparse.ArgumentParser(
        description="MindustryMCP 任务派发总账校验与串行登记工具（DevKit 兼容薄入口）",
        allow_abbrev=False,
    )
    _devkit_build_parser(parser)
    # 覆盖 DevKit 默认 "."，避免从仓外目录调用时误指向当前工作目录
    parser.set_defaults(root=str(REPO_ROOT))
    return parser


def main(argv: Optional[List[str]] = None) -> int:
    raw_args = list(sys.argv[1:] if argv is None else argv)

    # 先拒绝重复关键选项，再进行唯一一次禁缩写解析，确保加锁与执行使用同一组参数
    dup_err = _reject_duplicate_options(raw_args)
    if dup_err is not None:
        print(f"ERROR: {dup_err}", file=sys.stderr)
        return 2

    parser = _build_strict_parser()
    args = parser.parse_args(raw_args)

    if args.claim and args.done:
        print("ERROR: 参数 --claim 与 --done 不能同时指定", file=sys.stderr)
        return 2

    # 锁与执行绑定同一次解析结果，禁止通过 CLI 动态指定项目身份或旧锁协议。
    return run_adapter_args(
        args, root=REPO_ROOT, project_id="MindustryMCP", state_env=STATE_HOME_ENV,
        legacy_dir=_legacy_state_dir(), legacy_marker=LOCK_MARKER,
    )


if __name__ == "__main__":
    sys.exit(main())
