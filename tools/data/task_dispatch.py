#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 任务派发总账校验与串行登记工具（DevKit 兼容薄入口）。

说明：
  * 底层分片校验、DAG 环检、整文件互斥、门 2 Git 锚点核验、排他锁与受管看板刷新统一委托给
    `devkit.dispatch.engine`，并由根目录 `.devkit.json` 声明 11 域分片与环境变量；
  * 完整保留原有 CLI 参数（`--root`/`--authority`/`--proposal`/`--write`/`--check`/`--ready`/
    `--conflicts`/`--packet`/`--done-proposal`/`--claim`/`--done`/`--selftest`）与全部公开符号；
  * 为兼容过渡期并存的旧工作树（旧脚本默认锁目录为 `%LOCALAPPDATA%\\MindustryMCP\\dispatch`，而
    DevKit 默认锁目录为 `%LOCALAPPDATA%\\DevKit\\dispatch\\MindustryMCP`），当未显式设置
    `MINDUSTRYMCP_DISPATCH_STATE_HOME` 时，本入口的 `authority_lock()` 与 CLI `--claim`/`--done`
    按固定顺序同时持有旧路径排他锁与 DevKit 排他锁，确保旧脚本、薄入口与 `devkit dispatch`
    之间四向严格互斥、无穿透且无死锁。
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import sys
from pathlib import Path
from typing import Iterator, List, Optional

if os.name == "nt":
    import msvcrt  # type: ignore[import]

try:
    from devkit.core.io import normalize_rel_path as normalize_ref_path
    from devkit.core.io import path_conflict_key
    from devkit.dispatch.engine import (
        CARD_STATES,
        GATE2_MARKER_RE,
        GATE_STATUSES,
        HEX40_64_RE,
        HEX40_RE,
        HEX64_RE,
        ISO_TZ_RE,
        WRITE_MODES,
        WRITE_RESULTS,
        DispatchError,
        GitRepo,
        Snapshot,
        authority_lock as _devkit_authority_lock,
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


def _has_arg(args: List[str], name: str) -> bool:
    return any(item == name or item.startswith(name + "=") for item in args)


def _extract_opt_value(args: List[str], name: str) -> str:
    prefix = name + "="
    for idx, item in enumerate(args):
        if item.startswith(prefix):
            return item[len(prefix) :]
        if item == name and idx + 1 < len(args):
            return args[idx + 1]
    return ""


def main(argv: Optional[List[str]] = None) -> int:
    raw_args = list(sys.argv[1:] if argv is None else argv)
    # 保持原脚本默认面向本仓库根目录的行为（避免从外部目录调用时误指向当前 cwd）
    if (
        not _has_arg(raw_args, "--root")
        and "--selftest" not in raw_args
        and "-h" not in raw_args
        and "--help" not in raw_args
    ):
        raw_args = ["--root", str(REPO_ROOT), *raw_args]

    # CLI 执行 --claim / --done 且未显式指定 STATE_HOME_ENV 时，外层先持旧路径排他锁，
    # 内部再由 DevKit 持新路径排他锁，保障与旧工作树旧脚本的进程级互斥。
    needs_legacy_bridge = (
        "--selftest" not in raw_args
        and (_has_arg(raw_args, "--claim") or _has_arg(raw_args, "--done"))
        and not os.environ.get(STATE_HOME_ENV, "").strip()
    )
    authority_arg = _extract_opt_value(raw_args, "--authority").strip() if needs_legacy_bridge else ""

    if authority_arg:
        try:
            with _legacy_authority_lock(Path(authority_arg)):
                return _devkit_dispatch_main(raw_args)
        except Exception as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1

    return _devkit_dispatch_main(raw_args)


if __name__ == "__main__":
    sys.exit(main())
