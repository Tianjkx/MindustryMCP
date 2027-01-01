#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 文档自动化与受管区块共用基础库（DevKit 兼容薄入口）。

说明：
  * 本模块将底层严格 JSON、原子写入与受管区块逐字节保真原语统一转发至 `devkit.core.io`；
  * 保留原有公开导出符号、常量与 `--selftest` CLI 接口，供既有脚本零断裂复用。
"""

from __future__ import annotations

import argparse
import os
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Optional

try:
    from devkit.core.io import (
        BEGIN_TEMPLATE,
        END_TEMPLATE,
        ManagedBlockError,
        atomic_write_bytes,
        atomic_write_text_lf,
        check_managed_block_bytes,
        extract_managed_block_bytes,
        find_managed_block_span_bytes,
        load_json_object,
        render_managed_block_body_bytes,
        replace_managed_block_bytes,
    )
except ImportError as exc:
    raise ImportError(
        "未检测到 DevKit（>= 0.4.0）。请先安装 DevKit（例如在 DevKit 仓库目录执行 `python -m pip install -e .`）。"
    ) from exc


TOOLS_DATA_DIR = Path(__file__).resolve().parent
TOOLS_DIR = TOOLS_DATA_DIR.parent
REPO_ROOT = TOOLS_DIR.parent

__all__ = [
    "TOOLS_DATA_DIR",
    "TOOLS_DIR",
    "REPO_ROOT",
    "BEGIN_TEMPLATE",
    "END_TEMPLATE",
    "ManagedBlockError",
    "atomic_write_bytes",
    "atomic_write_text_lf",
    "find_managed_block_span_bytes",
    "render_managed_block_body_bytes",
    "replace_managed_block_bytes",
    "extract_managed_block_bytes",
    "check_managed_block_bytes",
    "load_json_object",
    "run_selftest",
    "main",
]


def _expect_raises(fn: Callable[[], Any], exc_type: type, label: str) -> None:
    try:
        fn()
    except exc_type:
        return
    raise AssertionError(f"预期抛出 {exc_type.__name__}：{label}")


def run_selftest() -> int:
    """在独立临时沙盒中验证经 DevKit 导出的原始字节保真、标记异常与原子写失败零残留。"""
    # 1. CRLF + 无尾换行块外逐字节保真
    prefix = b"# Header\r\nkeep-crlf  \r\n<!-- BEGIN GENERATED: task-dispatch -->\r\n"
    old_body = b"old line 1\r\n"
    suffix = b"<!-- END GENERATED: task-dispatch -->\r\ntail-no-eol"
    raw = prefix + old_body + suffix
    updated = replace_managed_block_bytes(raw, "task-dispatch", "new line 1\nnew line 2")
    assert updated.startswith(prefix), "CRLF 前导字节被破坏"
    assert updated.endswith(suffix), "无尾换行尾随字节被破坏"
    assert updated == prefix + b"new line 1\r\nnew line 2\r\n" + suffix
    ok, err = check_managed_block_bytes(updated, "task-dispatch", "new line 1\nnew line 2")
    assert ok, err
    ok_drift, _ = check_managed_block_bytes(updated, "task-dispatch", "other")
    assert not ok_drift, "漂移未被检出"

    # 2. 缺失、重复、倒置、嵌套标记均须 fail-closed
    _expect_raises(lambda: find_managed_block_span_bytes(b"no markers", "x"), ManagedBlockError, "缺失标记")
    dup = (
        b"<!-- BEGIN GENERATED: x -->\n<!-- END GENERATED: x -->\n"
        b"<!-- BEGIN GENERATED: x -->\n<!-- END GENERATED: x -->\n"
    )
    _expect_raises(lambda: find_managed_block_span_bytes(dup, "x"), ManagedBlockError, "重复标记")
    rev = b"<!-- END GENERATED: x -->\n<!-- BEGIN GENERATED: x -->\n"
    _expect_raises(lambda: find_managed_block_span_bytes(rev, "x"), ManagedBlockError, "倒置标记")
    nested = (
        b"<!-- BEGIN GENERATED: outer -->\n<!-- BEGIN GENERATED: x -->\n"
        b"<!-- END GENERATED: x -->\n<!-- END GENERATED: outer -->\n"
    )
    _expect_raises(lambda: find_managed_block_span_bytes(nested, "x"), ManagedBlockError, "嵌套标记")

    # 3. 原子写与失败零残留
    with tempfile.TemporaryDirectory() as tmpdir:
        base = Path(tmpdir)
        target = base / "sample.md"
        assert atomic_write_bytes(target, b"hello\r\nworld") is True
        assert atomic_write_bytes(target, b"hello\r\nworld") is False
        assert target.read_bytes() == b"hello\r\nworld"

        # 模拟 os.replace 抛出异常，确认原文件完好且无残留 .tmp- 文件
        orig_replace = os.replace

        def boom(_src: str, _dst: str) -> None:
            raise OSError("simulated replace failure")

        os.replace = boom  # type: ignore[assignment]
        try:
            _expect_raises(lambda: atomic_write_bytes(target, b"new-content"), OSError, "原子替换失败")
        finally:
            os.replace = orig_replace  # type: ignore[assignment]
        assert target.read_bytes() == b"hello\r\nworld", "异常后原文件被损坏"
        leftovers = list(base.glob(".tmp-*.atomic"))
        assert not leftovers, f"存在残留临时文件：{leftovers}"

    print("OK: doc_sync_common selftest passed (via DevKit).")
    return 0


def main(argv: Optional[list] = None) -> int:
    parser = argparse.ArgumentParser(description="文档自动化共用基础库自测入口（DevKit 薄入口）。")
    parser.add_argument("--selftest", action="store_true", help="运行临时沙盒自测")
    args = parser.parse_args(argv)
    if args.selftest:
        return run_selftest()
    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
