#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 文档自动化与受管区块共用基础库（Python 3.8+ 兼容）。

职责：
  * 仓库根定位与 UTF-8 无 BOM 读取；
  * 同目录临时文件 + flush + fsync + os.replace 原子写入（崩溃不破坏原文件）；
  * 原始字节级受管区块定位、抽取与原位替换（严禁归一化块外换行，确保块外逐字节保真）；
  * --selftest：在独立临时沙盒内验证 CRLF、无尾换行、标记异常及失败零残留。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Dict, Optional, Tuple


TOOLS_DATA_DIR = Path(__file__).resolve().parent
TOOLS_DIR = TOOLS_DATA_DIR.parent
REPO_ROOT = TOOLS_DIR.parent

BEGIN_TEMPLATE = "<!-- BEGIN GENERATED: {block_id} -->"
END_TEMPLATE = "<!-- END GENERATED: {block_id} -->"


class ManagedBlockError(ValueError):
    """受管区块标记缺失、重复、倒置或嵌套异常（fail-closed）。"""


def atomic_write_bytes(path: Path, data: bytes) -> bool:
    """按原始字节原子写入目标文件；内容完全一致时不触盘。返回是否实际写入。"""
    if path.is_file():
        existing = path.read_bytes()
        if existing == data:
            return False
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path: Optional[Path] = None
    try:
        fd, tmp_name = tempfile.mkstemp(prefix=".tmp-", suffix=".atomic", dir=str(path.parent))
        tmp_path = Path(tmp_name)
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(str(tmp_path), str(path))
        tmp_path = None
        return True
    finally:
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def atomic_write_text_lf(path: Path, content: str) -> bool:
    """以 UTF-8 无 BOM + LF 换行原子写盘。"""
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    if not normalized.endswith("\n"):
        normalized += "\n"
    return atomic_write_bytes(path, normalized.encode("utf-8"))


def _detect_eol(raw: bytes) -> bytes:
    """检测字节流主换行符（优先保留 CRLF）。"""
    return b"\r\n" if b"\r\n" in raw else b"\n"


def _iter_managed_markers(raw: bytes) -> list:
    """逐行扫描所有受管区块开始/结束标记（返回 (kind, block_id, line_start, line_end)）。"""
    pattern = re.compile(
        rb"^[ \t]*<!-- (BEGIN|END) GENERATED: ([A-Za-z0-9_.-]+) -->[ \t]*(?:\r\n|\n|\r|$)",
        re.MULTILINE,
    )
    items = []
    for m in pattern.finditer(raw):
        kind = m.group(1).decode("ascii")
        bid = m.group(2).decode("ascii")
        items.append((kind, bid, m.start(), m.end()))
    return items


def find_managed_block_span_bytes(raw: bytes, block_id: str) -> Tuple[int, int, int, int]:
    """在原始字节流中定位唯一成对的受管区块，并拒绝嵌套、重复、倒置或缺失。

    返回 (begin_line_start, content_start, content_end, end_line_end)。
    """
    markers = _iter_managed_markers(raw)
    stack = []
    target_spans = []
    for kind, bid, line_start, line_end in markers:
        if kind == "BEGIN":
            if stack:
                # 若当前处于目标块内，或目标块被嵌套在别的块内，均按 fail-closed 拒绝
                if stack[-1][0] == block_id or bid == block_id:
                    raise ManagedBlockError(
                        f"受管区块存在非法嵌套：{stack[-1][0]!r} 内嵌套 {bid!r}"
                    )
            stack.append((bid, line_start, line_end))
        else:
            if not stack:
                raise ManagedBlockError(f"受管区块结束标记多余：{bid!r}")
            open_bid, open_start, open_end = stack.pop()
            if open_bid != bid:
                raise ManagedBlockError(
                    f"受管区块标记不配对或错序：{open_bid!r} 与 {bid!r}"
                )
            if bid == block_id:
                target_spans.append((open_start, open_end, line_start, line_end))

    if stack:
        unclosed = ", ".join(item[0] for item in stack)
        raise ManagedBlockError(f"存在未闭合的受管区块：{unclosed}")

    if len(target_spans) == 0:
        raise ManagedBlockError(
            f"缺少受管区块标记对：{BEGIN_TEMPLATE.format(block_id=block_id)} ... "
            f"{END_TEMPLATE.format(block_id=block_id)}"
        )
    if len(target_spans) > 1:
        raise ManagedBlockError(f"受管区块 {block_id!r} 重复出现（{len(target_spans)} 次）")
    return target_spans[0]


def render_managed_block_body_bytes(body: str, eol: bytes) -> bytes:
    """按指定换行符规范化块内文本。"""
    cleaned = body.replace("\r\n", "\n").replace("\r", "\n").strip("\n")
    if not cleaned:
        return b""
    return (cleaned + "\n").encode("utf-8").replace(b"\n", eol)


def replace_managed_block_bytes(raw: bytes, block_id: str, body: str) -> bytes:
    """在原始字节流中原位替换受管区块内容，确保块外所有字节（含 CRLF、无尾换行）零改动。"""
    _, content_start, content_end, _ = find_managed_block_span_bytes(raw, block_id)
    eol = _detect_eol(raw)
    new_body = render_managed_block_body_bytes(body, eol)
    return raw[:content_start] + new_body + raw[content_end:]


def extract_managed_block_bytes(raw: bytes, block_id: str) -> bytes:
    """抽取受管区块内原始字节内容。"""
    _, content_start, content_end, _ = find_managed_block_span_bytes(raw, block_id)
    return raw[content_start:content_end]


def check_managed_block_bytes(raw: bytes, block_id: str, expected_body: str) -> Tuple[bool, str]:
    """核对原始字节流中的受管区块是否与期望输出完全一致。"""
    try:
        actual = extract_managed_block_bytes(raw, block_id)
    except ManagedBlockError as exc:
        return False, str(exc)
    eol = _detect_eol(raw)
    expected = render_managed_block_body_bytes(expected_body, eol)
    if actual != expected:
        return False, f"受管区块 {block_id!r} 内容已与真源漂移（请运行 --write 刷新）"
    return True, ""


def load_json_object(path: Path) -> Dict[str, Any]:
    """以 UTF-8 读取并解析 JSON 对象。"""
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"JSON 根节点必须为对象：{path}")
    return data


def _expect_raises(fn: Callable[[], Any], exc_type: type, label: str) -> None:
    try:
        fn()
    except exc_type:
        return
    raise AssertionError(f"预期抛出 {exc_type.__name__}：{label}")


def run_selftest() -> int:
    """在独立临时沙盒中验证原始字节保真、标记异常与原子写失败零残留。"""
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

    print("OK: doc_sync_common selftest passed.")
    return 0


def main(argv: Optional[list] = None) -> int:
    parser = argparse.ArgumentParser(description="文档自动化共用基础库自测入口。")
    parser.add_argument("--selftest", action="store_true", help="运行临时沙盒自测")
    args = parser.parse_args(argv)
    if args.selftest:
        return run_selftest()
    parser.print_help()
    return 0


if __name__ == "__main__":
    sys.exit(main())
