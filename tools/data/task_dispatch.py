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
  * 为兼容过渡期并存的旧工作树（旧脚本默认锁目录为 `%LOCALAPPDATA%\\MindustryMCP\\dispatch`，而
    DevKit 默认锁目录为 `%LOCALAPPDATA%\\DevKit\\dispatch\\MindustryMCP`），当未显式设置
    `MINDUSTRYMCP_DISPATCH_STATE_HOME` 时，本入口的 `authority_lock()` 与 CLI `--claim`/`--done`
    基于**同一次 `allow_abbrev=False` 参数解析**得到的最终 `action`/`authority`（并拒绝重复关键选项），
    按固定顺序同时持有旧路径排他锁与 DevKit 排他锁；
  * **过渡期并行禁令**：旧工作树原版脚本与裸 `devkit dispatch` 默认锁路径不同、互不排斥，
    严禁二者在未统一 `MINDUSTRYMCP_DISPATCH_STATE_HOME` 时并行写账；必须统一走本兼容薄入口，
    或确保所有进程均显式设置同一 `MINDUSTRYMCP_DISPATCH_STATE_HOME`。
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import os
import re
import sys
from pathlib import Path
from typing import Iterator, List, Optional

if os.name == "nt":
    import msvcrt  # type: ignore[import]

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
        authority_lock as _devkit_authority_lock,
        build_parser as _devkit_build_parser,
        normalize_writeset,
        run_args as _devkit_run_args,
        run_selftest,
        shard_fingerprint,
        writeset_digest,
    )
except ImportError as exc:
    raise ImportError(
        "未检测到 DevKit（>= 0.4.0）。请先安装 DevKit（例如在 DevKit 仓库目录执行 `python -m pip install -e .`）。"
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
def _legacy_authority_lock(authority_root: Path) -> Iterator[None]:
    """获取旧路径排他文件锁，与尚未切换的旧工作树脚本保持同文件互斥。"""
    state_dir = _legacy_state_dir()
    state_dir.mkdir(parents=True, exist_ok=True)
    key = hashlib.sha256(str(authority_root.resolve()).casefold().encode("utf-8")).hexdigest()[:16]
    lock_path = state_dir / f"lock-{key}.lock"

    fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR)
    locked = False
    try:
        if os.name == "nt":
            os.lseek(fd, 0, os.SEEK_SET)
            try:
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)  # type: ignore[attr-defined]
                locked = True
            except OSError as exc:
                raise DispatchError(f"派发旧路径锁正被其他进程占用：{lock_path}") from exc
        else:
            import fcntl  # type: ignore[import]

            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                locked = True
            except OSError as exc:
                raise DispatchError(f"派发旧路径锁正被其他进程占用：{lock_path}") from exc
        os.lseek(fd, 0, os.SEEK_SET)
        os.write(fd, LOCK_MARKER)
        os.ftruncate(fd, len(LOCK_MARKER))
        yield
    finally:
        if locked and os.name == "nt":
            try:
                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)  # type: ignore[attr-defined]
            except OSError:
                pass
        os.close(fd)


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
    env_home = os.environ.get(state_home_env, "").strip()
    if env_home:
        with _devkit_authority_lock(authority_root, project_id, state_home_env):
            yield
        return
    with _legacy_authority_lock(authority_root):
        with _devkit_authority_lock(authority_root, project_id, state_home_env):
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

    # CLI 执行 --claim / --done 且未显式指定 STATE_HOME_ENV 时，外层先持旧路径排他锁，
    # 内部再由 DevKit 持新路径排他锁，保障与旧工作树旧脚本的进程级互斥。
    needs_legacy_bridge = (
        not args.selftest
        and bool(args.claim or args.done)
        and not os.environ.get(STATE_HOME_ENV, "").strip()
    )
    authority_arg = args.authority.strip() if needs_legacy_bridge else ""

    if authority_arg:
        try:
            with _legacy_authority_lock(Path(authority_arg)):
                return _devkit_run_args(args)
        except Exception as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1

    return _devkit_run_args(args)


if __name__ == "__main__":
    sys.exit(main())
