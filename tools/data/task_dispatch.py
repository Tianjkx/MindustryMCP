#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""MindustryMCP 轻量化单文件任务派发器（Python 3.8+ 兼容）。

设计原则：
  * 自包含、零 CMake/FogMirror 专有耦合；复用同目录 doc_sync_common 的原始字节保真与原子写入；
  * 11 个固定 TaskSet 分片：GOV/LIC/BRG/KNW/OBS/LOG/PWR/CMP/ACT/CAM/BEN；
  * 第一版采用整文件互斥（Unicode NFC + Git 路径规范化）；
  * 门 2 机器记录校验：从 Git 固定提交解析 <commitSHA>:<path>#<anchor> 并核对 planBlob 与 writeSetDigest；
  * 无 HEAD 引导期保护：未存在任何 Git 提交时仅允许 --selftest，其余命令非零退出且零写入；
  * --selftest：全程在独立 tempfile.TemporaryDirectory() 临时 Git 仓内验证正反例。
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Set, Tuple

if os.name == "nt":
    import msvcrt  # type: ignore[import]

TOOLS_DATA_DIR = Path(__file__).resolve().parent
if str(TOOLS_DATA_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DATA_DIR))

from doc_sync_common import (  # noqa: E402
    REPO_ROOT,
    atomic_write_bytes,
    check_managed_block_bytes,
    replace_managed_block_bytes,
)

DISPATCH_REL = Path("docs/plans/dispatch")
README_REL = Path("docs/plans/README.md")
SCHEMA_NAME = "dispatch.schema.json"
BOARD_BLOCK_ID = "task-dispatch"

SETS = ("GOV", "LIC", "BRG", "KNW", "OBS", "LOG", "PWR", "CMP", "ACT", "CAM", "BEN")
BASE_ENV = "MINDUSTRYMCP_DISPATCH_BASE"
STATE_HOME_ENV = "MINDUSTRYMCP_DISPATCH_STATE_HOME"
LOCK_MARKER = b"mindustrymcp-task-dispatch-lock-v1\n"

GATE_STATUSES = ("DRAFT", "ACT2_APPROVED", "GATE2_APPROVED", "ARCHIVED")
CARD_STATES = ("OPEN", "ACTIVE", "DONE")
WRITE_MODES = ("Existing", "New")
WRITE_RESULTS = ("update", "delete", "create")

HEX40_RE = re.compile(r"^[0-9a-f]{40}$")
HEX40_64_RE = re.compile(r"^[0-9a-f]{40,64}$")
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
ISO_TZ_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$")
GATE2_MARKER_RE = re.compile(
    r"<!--\s*Gate2:\s*(\S+)\s+([0-9a-f]{40,64})\s+([0-9a-f]{64})\s*-->"
)


class DispatchError(ValueError):
    """派发校验、锁竞争或基线异常（fail-closed）。"""


def _require(cond: bool, msg: str) -> None:
    if not cond:
        raise DispatchError(msg)


def _exact_keys(obj: Dict[str, Any], required: Tuple[str, ...], ctx: str) -> None:
    _require(isinstance(obj, dict), f"{ctx} 必须为 JSON 对象")
    req = set(required)
    got = set(obj.keys())
    missing = sorted(req - got)
    extra = sorted(got - req)
    _require(not missing, f"{ctx} 缺少必填字段：{missing}")
    _require(not extra, f"{ctx} 存在未允许字段：{extra}")


def normalize_ref_path(ref: str) -> str:
    """规范化仓库相对路径（POSIX 斜杠 + Unicode NFC + 拒绝越界）。"""
    _require(isinstance(ref, str) and bool(ref.strip()), "写集路径必须为非空字符串")
    norm = unicodedata.normalize("NFC", ref.replace("\\", "/").strip())
    _require(not norm.startswith("/") and not re.match(r"^[A-Za-z]:", norm), f"禁止绝对路径：{ref}")
    parts = norm.split("/")
    _require(all(p not in ("", ".", "..") for p in parts), f"非法相对路径段：{ref}")
    return "/".join(parts)


def path_conflict_key(ref: str) -> str:
    """Windows 大小写不敏感互斥键（Unicode NFC + casefold）。"""
    return normalize_ref_path(ref).casefold()


def normalize_writeset(items: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """规范化整文件写集列表并按 (ref, mode, result) 排序。"""
    _require(isinstance(items, list), "exactWriteSet 必须为数组")
    normalized: List[Dict[str, str]] = []
    seen = set()
    for idx, item in enumerate(items):
        _exact_keys(item, ("mode", "ref", "result"), f"exactWriteSet[{idx}]")
        mode = item["mode"]
        result = item["result"]
        _require(mode in WRITE_MODES, f"exactWriteSet[{idx}].mode 非法：{mode}")
        _require(result in WRITE_RESULTS, f"exactWriteSet[{idx}].result 非法：{result}")
        if mode == "New":
            _require(result == "create", f"New 项 result 必须为 create：{item}")
        else:
            _require(result in ("update", "delete"), f"Existing 项 result 必须为 update/delete：{item}")
        ref = normalize_ref_path(item["ref"])
        key = (ref.casefold(), mode, result)
        _require(key not in seen, f"exactWriteSet 存在重复路径项：{ref}")
        seen.add(key)
        normalized.append({"mode": mode, "ref": ref, "result": result})
    normalized.sort(key=lambda x: (x["ref"], x["mode"], x["result"]))
    return normalized


def writeset_digest(items: List[Dict[str, Any]]) -> str:
    """按 UTF-8 紧凑 JSON 计算规范化写集 SHA-256。"""
    normalized = normalize_writeset(items)
    payload = json.dumps(normalized, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def shard_fingerprint(shards: Dict[str, bytes]) -> str:
    """计算全部分片原始字节的确定性指纹，防止过期提案并发写入。"""
    h = hashlib.sha256()
    for set_id in sorted(shards.keys()):
        h.update(set_id.encode("ascii"))
        h.update(b"\0")
        h.update(hashlib.sha256(shards[set_id]).digest())
        h.update(b"\n")
    return h.hexdigest()


class GitRepo:
    """最小只读 Git 查询包装器。"""

    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def run(self, *args: str, check: bool = True) -> subprocess.CompletedProcess:
        proc = subprocess.run(
            ["git", *args],
            cwd=str(self.root),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        if check and proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="replace").strip()
            raise DispatchError(f"Git 命令失败 ({' '.join(args)}): {err}")
        return proc

    def has_head(self) -> bool:
        proc = self.run("rev-parse", "--verify", "HEAD", check=False)
        return proc.returncode == 0

    def resolve_commit(self, ref: str) -> str:
        proc = self.run("rev-parse", "--verify", f"{ref}^{{commit}}", check=False)
        _require(proc.returncode == 0, f"无法解析 Git 提交引用：{ref}")
        sha = proc.stdout.decode("ascii").strip()
        _require(bool(HEX40_RE.match(sha)), f"无效提交 SHA：{sha}")
        return sha

    def blob_sha(self, commit: str, rel_path: str) -> Optional[str]:
        norm = normalize_ref_path(rel_path)
        proc = self.run("rev-parse", "--verify", f"{commit}:{norm}", check=False)
        if proc.returncode != 0:
            return None
        return proc.stdout.decode("ascii").strip()

    def show_bytes(self, commit: str, rel_path: str) -> Optional[bytes]:
        norm = normalize_ref_path(rel_path)
        proc = self.run("show", f"{commit}:{norm}", check=False)
        if proc.returncode != 0:
            return None
        return proc.stdout

    def is_ancestor(self, older: str, newer: str) -> bool:
        proc = self.run("merge-base", "--is-ancestor", older, newer, check=False)
        return proc.returncode == 0

    def current_base(self) -> str:
        _require(self.has_head(), "当前仓库尚无任何 Git 提交（缺少 HEAD 基线）。请先完成首次基线提交后再执行派发命令。")
        env_base = os.environ.get(BASE_ENV, "").strip()
        if env_base:
            return self.resolve_commit(env_base)
        return self.resolve_commit("HEAD")


def _state_dir_for(repo_root: Path) -> Path:
    env_home = os.environ.get(STATE_HOME_ENV, "").strip()
    if env_home:
        return Path(env_home)
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / "MindustryMCP" / "dispatch"
    xdg = os.environ.get("XDG_STATE_HOME") or str(Path.home() / ".local" / "state")
    return Path(xdg) / "mindustrymcp" / "dispatch"


@contextlib.contextmanager
def authority_lock(authority_root: Path) -> Iterator[None]:
    """针对权威集成工作树获取独占排他文件锁（Windows 使用 msvcrt.locking）。"""
    state_dir = _state_dir_for(authority_root)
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
                raise DispatchError(f"派发锁正被其他进程占用：{lock_path}") from exc
        else:
            import fcntl  # type: ignore[import]
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                locked = True
            except OSError as exc:
                raise DispatchError(f"派发锁正被其他进程占用：{lock_path}") from exc
        os.lseek(fd, 0, os.SEEK_SET)
        os.write(fd, LOCK_MARKER)
        os.ftruncate(fd, len(LOCK_MARKER))
        yield
    finally:
        if locked:
            if os.name == "nt":
                try:
                    os.lseek(fd, 0, os.SEEK_SET)
                    msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)  # type: ignore[attr-defined]
                except OSError:
                    pass
        os.close(fd)


def _validate_shard_obj(set_id: str, obj: Dict[str, Any]) -> None:
    _exact_keys(
        obj,
        ("schemaVersion", "setId", "name", "goal", "ownedState", "boundary", "subsets", "packages"),
        f"{set_id}.json",
    )
    _require(obj["schemaVersion"] == 1, f"{set_id}.json schemaVersion 必须为 1")
    _require(obj["setId"] == set_id, f"{set_id}.json setId 不匹配：{obj['setId']}")
    for k in ("name", "goal", "ownedState", "boundary"):
        _require(isinstance(obj[k], str) and bool(obj[k].strip()), f"{set_id}.{k} 必须为非空字符串")
    _require(isinstance(obj["subsets"], list), f"{set_id}.subsets 必须为数组")
    subset_ids = set()
    for i, sub in enumerate(obj["subsets"]):
        _exact_keys(sub, ("subsetId", "name", "boundary"), f"{set_id}.subsets[{i}]")
        _require(sub["subsetId"] not in subset_ids, f"{set_id} 重复 subsetId：{sub['subsetId']}")
        subset_ids.add(sub["subsetId"])

    _require(isinstance(obj["packages"], list), f"{set_id}.packages 必须为数组")
    pkg_ids = set()
    for i, pkg in enumerate(obj["packages"]):
        ctx = f"{set_id}.packages[{i}]"
        _exact_keys(
            pkg,
            ("pkgId", "subsetId", "planDoc", "reviewDoc", "goal", "gateStatus", "gate2", "cards"),
            ctx,
        )
        _require(isinstance(pkg["pkgId"], str) and bool(pkg["pkgId"].strip()), f"{ctx}.pkgId 非法")
        _require(pkg["pkgId"] not in pkg_ids, f"{set_id} 重复 pkgId：{pkg['pkgId']}")
        pkg_ids.add(pkg["pkgId"])
        if pkg["subsetId"] is not None:
            _require(pkg["subsetId"] in subset_ids, f"{ctx}.subsetId 未定义：{pkg['subsetId']}")
        normalize_ref_path(pkg["planDoc"])
        if pkg["reviewDoc"] is not None:
            normalize_ref_path(pkg["reviewDoc"])
        gs = pkg["gateStatus"]
        _require(gs in GATE_STATUSES, f"{ctx}.gateStatus 非法：{gs}")
        g2 = pkg["gate2"]
        if gs == "DRAFT":
            _require(g2 is None, f"{ctx} gateStatus=DRAFT 时 gate2 必须为 null")
        if gs == "GATE2_APPROVED":
            _require(g2 is not None, f"{ctx} gateStatus=GATE2_APPROVED 时 gate2 不得为 null")
        if g2 is not None:
            _exact_keys(g2, ("decisionRef", "approvedPlanBlob", "approvals"), f"{ctx}.gate2")
            _require(isinstance(g2["decisionRef"], str) and ":" in g2["decisionRef"], f"{ctx}.gate2.decisionRef 格式非法")
            _require(bool(HEX40_64_RE.match(g2["approvedPlanBlob"])), f"{ctx}.gate2.approvedPlanBlob 非法")
            _require(isinstance(g2["approvals"], list) and len(g2["approvals"]) >= 1, f"{ctx}.gate2.approvals 必须非空")
            seen_app = set()
            for j, ap in enumerate(g2["approvals"]):
                _exact_keys(ap, ("cardId", "writeSetDigest"), f"{ctx}.gate2.approvals[{j}]")
                _require(ap["cardId"] not in seen_app, f"{ctx}.gate2.approvals 重复卡号：{ap['cardId']}")
                seen_app.add(ap["cardId"])
                _require(bool(HEX64_RE.match(ap["writeSetDigest"])), f"{ctx}.gate2.approvals[{j}].writeSetDigest 非法")

        _require(isinstance(pkg["cards"], list), f"{ctx}.cards 必须为数组")
        for k, card in enumerate(pkg["cards"]):
            cctx = f"{ctx}.cards[{k}]"
            _exact_keys(
                card,
                ("cardId", "title", "state", "from", "dependsOn", "exactWriteSet", "owner", "startedAt", "evidence", "blocker"),
                cctx,
            )
            _require(card["state"] in CARD_STATES, f"{cctx}.state 非法：{card['state']}")
            _require(isinstance(card["dependsOn"], list), f"{cctx}.dependsOn 必须为数组")
            normalize_writeset(card["exactWriteSet"])
            if gs == "DRAFT":
                _require(card["state"] == "OPEN", f"{cctx} 所属包为 DRAFT 时卡片状态必须为 OPEN")
            if card["owner"] is not None:
                _exact_keys(card["owner"], ("thread", "worktree", "branch"), f"{cctx}.owner")
            if card["startedAt"] is not None:
                _require(bool(ISO_TZ_RE.match(card["startedAt"])), f"{cctx}.startedAt 须为带时区 ISO 时间")
            if card["state"] == "ACTIVE":
                _require(card["owner"] is not None and card["startedAt"] is not None, f"{cctx} ACTIVE 须含 owner 与 startedAt")
            if card["state"] == "DONE":
                _require(card["owner"] is None and card["evidence"] is not None, f"{cctx} DONE 须清空 owner 并含 evidence")
            if card["evidence"] is not None:
                _exact_keys(card["evidence"], ("integrationCommit", "commits", "checks", "docs"), f"{cctx}.evidence")
                _require(bool(HEX40_RE.match(card["evidence"]["integrationCommit"])), f"{cctx}.evidence.integrationCommit 非法")
                _require(isinstance(card["evidence"]["commits"], list) and len(card["evidence"]["commits"]) >= 1, f"{cctx}.evidence.commits 非空")
                for csha in card["evidence"]["commits"]:
                    _require(bool(HEX40_RE.match(csha)), f"{cctx}.evidence.commits 含非法 SHA：{csha}")
                _require(isinstance(card["evidence"]["checks"], list) and len(card["evidence"]["checks"]) >= 1, f"{cctx}.evidence.checks 非空")
                for chk in card["evidence"]["checks"]:
                    _exact_keys(chk, ("command", "exitCode", "ref"), f"{cctx}.evidence.checks[]")
                    _require(isinstance(chk["exitCode"], int) and not isinstance(chk["exitCode"], bool), f"{cctx}.evidence.checks.exitCode 须为整数")
            if card["blocker"] is not None:
                _exact_keys(card["blocker"], ("title", "reason", "retryWhen"), f"{cctx}.blocker")


class Snapshot:
    """从仓库读取并校验 11 个分片、DAG 与派生状态。"""

    def __init__(self, root: Path, base_commit: Optional[str] = None) -> None:
        self.root = root.resolve()
        self.git = GitRepo(self.root)
        self.base = base_commit or self.git.current_base()
        self.schema_path = self.root / DISPATCH_REL / SCHEMA_NAME
        _require(self.schema_path.is_file(), f"缺少派发 Schema：{self.schema_path}")
        self.raw_shards: Dict[str, bytes] = {}
        self.shards: Dict[str, Dict[str, Any]] = {}
        self.cards: Dict[str, Dict[str, Any]] = {}
        self.card_pkg: Dict[str, Dict[str, Any]] = {}
        self.card_set: Dict[str, str] = {}
        self.status: Dict[str, str] = {}
        self.conflicts: List[Tuple[str, str, str]] = []
        self._load_and_validate()
        self.fingerprint = shard_fingerprint(self.raw_shards)
        self._compute_statuses()

    def _load_and_validate(self) -> None:
        dispatch_dir = self.root / DISPATCH_REL
        _require(dispatch_dir.is_dir(), f"缺少派发分片目录：{dispatch_dir}")
        for set_id in SETS:
            p = dispatch_dir / f"{set_id}.json"
            _require(p.is_file(), f"缺少领域分片：{p}")
            raw = p.read_bytes()
            obj = json.loads(raw.decode("utf-8"))
            _validate_shard_obj(set_id, obj)
            self.raw_shards[set_id] = raw
            self.shards[set_id] = obj
            for pkg in obj["packages"]:
                for card in pkg["cards"]:
                    cid = card["cardId"]
                    _require(cid not in self.cards, f"全局重复卡号：{cid}")
                    self.cards[cid] = card
                    self.card_pkg[cid] = pkg
                    self.card_set[cid] = set_id

        # 校验依赖引用存在与 DAG 无环
        for cid, card in self.cards.items():
            for dep in card["dependsOn"]:
                _require(dep in self.cards, f"卡 {cid} 引用了未知前置卡：{dep}")
        state_visit: Dict[str, int] = {}

        def dfs(node: str) -> None:
            st = state_visit.get(node, 0)
            if st == 2:
                return
            _require(st != 1, f"任务依赖存在环：{node}")
            state_visit[node] = 1
            for dep in self.cards[node]["dependsOn"]:
                dfs(dep)
            state_visit[node] = 2

        for cid in sorted(self.cards.keys()):
            dfs(cid)

    def _gate2_valid(self, card_id: str) -> bool:
        pkg = self.card_pkg[card_id]
        card = self.cards[card_id]
        if pkg["gateStatus"] != "GATE2_APPROVED" or pkg["gate2"] is None:
            return False
        g2 = pkg["gate2"]
        approval_map = {a["cardId"]: a["writeSetDigest"] for a in g2["approvals"]}
        expected_digest = writeset_digest(card["exactWriteSet"])
        if approval_map.get(card_id) != expected_digest:
            return False
        # 核对计划文档 Git blob
        plan_blob = self.git.blob_sha(self.base, pkg["planDoc"])
        if plan_blob != g2["approvedPlanBlob"]:
            return False
        # 核对 decisionRef（格式：<commitSHA>:<repoRelPath>#<anchor>）
        dec = g2["decisionRef"]
        commit_part, rest = dec.split(":", 1)
        if not HEX40_RE.match(commit_part):
            return False
        dec_path = rest.split("#", 1)[0]
        dec_bytes = self.git.show_bytes(commit_part, dec_path)
        if dec_bytes is None:
            return False
        dec_text = dec_bytes.decode("utf-8", errors="replace")
        for m in GATE2_MARKER_RE.finditer(dec_text):
            if m.group(1) == card_id and m.group(2) == g2["approvedPlanBlob"] and m.group(3) == expected_digest:
                return True
        return False

    def _writeset_keys(self, card_id: str) -> Set[str]:
        return {path_conflict_key(item["ref"]) for item in self.cards[card_id]["exactWriteSet"]}

    def _compute_statuses(self) -> None:
        active_keys: Dict[str, List[str]] = {}
        for cid, card in self.cards.items():
            if card["state"] == "ACTIVE":
                for k in self._writeset_keys(cid):
                    active_keys.setdefault(k, []).append(cid)
        for k, owners in sorted(active_keys.items()):
            if len(owners) > 1:
                self.conflicts.append((k, owners[0], owners[1]))

        for cid in sorted(self.cards.keys()):
            card = self.cards[cid]
            if card["state"] in ("ACTIVE", "DONE"):
                self.status[cid] = card["state"]
                continue
            if card["blocker"] is not None:
                self.status[cid] = "BLOCKED_BY_WRI"
                continue
            if not self._gate2_valid(cid):
                self.status[cid] = "WAITING_GATE2"
                continue
            if any(self.cards[dep]["state"] != "DONE" for dep in card["dependsOn"]):
                self.status[cid] = "BLOCKED_DEP"
                continue
            my_keys = self._writeset_keys(cid)
            if any(k in active_keys for k in my_keys):
                self.status[cid] = "BLOCKED_BY_WRI"
                continue
            self.status[cid] = "READY"

    def render_board(self) -> str:
        counts = {s: 0 for s in ("ACTIVE", "WAITING_GATE2", "BLOCKED_DEP", "BLOCKED_BY_WRI", "READY", "DONE")}
        for st in self.status.values():
            counts[st] = counts.get(st, 0) + 1
        lines = [
            "> 由 `tools/data/task_dispatch.py` 从 `docs/plans/dispatch/` 自动生成，严禁手改。",
            "",
            f"ACTIVE: {counts['ACTIVE']} · WAITING_GATE2: {counts['WAITING_GATE2']} · "
            f"BLOCKED_DEP: {counts['BLOCKED_DEP']} · BLOCKED_BY_WRI: {counts['BLOCKED_BY_WRI']} · "
            f"READY: {counts['READY']} · DONE: {counts['DONE']}",
            "",
            "| TaskSet | 卡号 | 标题 | 派发状态 | 占用或阻塞 |",
            "|---|---|---|---|---|",
        ]
        for cid in sorted(self.cards.keys()):
            card = self.cards[cid]
            note = ""
            if card["state"] == "ACTIVE" and card["owner"] is not None:
                note = card["owner"]["branch"]
            elif card["blocker"] is not None:
                note = card["blocker"]["title"]
            elif self.status[cid] == "WAITING_GATE2":
                note = "未过门 2"
            lines.append(f"| {self.card_set[cid]} | {cid} | {card['title']} | {self.status[cid]} | {note} |")
        return "\n".join(lines)

    def make_packet(self, card_id: str) -> Dict[str, Any]:
        _require(card_id in self.cards, f"未知卡号：{card_id}")
        st = self.status[card_id]
        _require(st == "READY", f"卡 {card_id} 当前状态为 {st}，不可生成领取提议（须为 READY）")
        card = self.cards[card_id]
        pkg = self.card_pkg[card_id]
        return {
            "action": "claim",
            "cardId": card_id,
            "baseCommit": self.base,
            "shardFingerprint": self.fingerprint,
            "planDoc": pkg["planDoc"],
            "approvedPlanBlob": pkg["gate2"]["approvedPlanBlob"],
            "decisionRef": pkg["gate2"]["decisionRef"],
            "writeSetDigest": writeset_digest(card["exactWriteSet"]),
            "owner": {"thread": "", "worktree": "", "branch": ""},
        }

    def make_done_proposal(self, card_id: str) -> Dict[str, Any]:
        _require(card_id in self.cards, f"未知卡号：{card_id}")
        st = self.status[card_id]
        _require(st == "ACTIVE", f"卡 {card_id} 当前状态为 {st}，不可生成核销提议（须为 ACTIVE）")
        return {
            "action": "done",
            "cardId": card_id,
            "baseCommit": self.base,
            "shardFingerprint": self.fingerprint,
            "evidence": {"integrationCommit": "", "commits": [], "checks": [], "docs": []},
        }


def _apply_transition(authority: Path, card_id: str, proposal: Dict[str, Any], claiming: bool) -> None:
    authority = authority.resolve()
    with authority_lock(authority):
        snap = Snapshot(authority)
        _require(proposal.get("cardId") == card_id, "提案 cardId 不匹配")
        _require(proposal.get("baseCommit") == snap.base, "提案 baseCommit 已过期，请重新计算")
        _require(proposal.get("shardFingerprint") == snap.fingerprint, "提案 shardFingerprint 已过期，请重新计算")
        set_id = snap.card_set[card_id]
        shard_obj = snap.shards[set_id]
        card = snap.cards[card_id]

        if claiming:
            _require(snap.status[card_id] == "READY", f"卡 {card_id} 状态为 {snap.status[card_id]}，拒绝领取")
            _require(proposal.get("writeSetDigest") == writeset_digest(card["exactWriteSet"]), "写集摘要不匹配")
            owner = proposal.get("owner")
            _exact_keys(owner, ("thread", "worktree", "branch"), "proposal.owner")
            _require(all(isinstance(owner[k], str) and owner[k].strip() for k in ("thread", "worktree", "branch")), "owner 字段不可为空")
            card["state"] = "ACTIVE"
            card["owner"] = owner
            card["startedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        else:
            _require(snap.status[card_id] == "ACTIVE", f"卡 {card_id} 状态为 {snap.status[card_id]}，拒绝核销")
            ev = proposal.get("evidence")
            _exact_keys(ev, ("integrationCommit", "commits", "checks", "docs"), "proposal.evidence")
            _require(bool(HEX40_RE.match(ev["integrationCommit"])), "evidence.integrationCommit 非法")
            _require(snap.git.is_ancestor(ev["integrationCommit"], snap.base), "integrationCommit 不在当前集成历史中")
            for csha in ev["commits"]:
                _require(snap.git.is_ancestor(csha, ev["integrationCommit"]), f"实施提交不可达：{csha}")
            card["state"] = "DONE"
            card["owner"] = None
            card["startedAt"] = None
            card["blocker"] = None
            card["evidence"] = ev

        shard_path = authority / DISPATCH_REL / f"{set_id}.json"
        new_shard_bytes = (json.dumps(shard_obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        atomic_write_bytes(shard_path, new_shard_bytes)

        # 同步刷新受管看板（原始字节保真）
        readme_path = authority / README_REL
        refreshed = Snapshot(authority, base_commit=snap.base)
        updated_readme = replace_managed_block_bytes(readme_path.read_bytes(), BOARD_BLOCK_ID, refreshed.render_board())
        atomic_write_bytes(readme_path, updated_readme)


def _write_readme_board(root: Path, snap: Snapshot) -> bool:
    readme_path = root / README_REL
    _require(readme_path.is_file(), f"缺少计划首页：{readme_path}")
    raw = readme_path.read_bytes()
    updated = replace_managed_block_bytes(raw, BOARD_BLOCK_ID, snap.render_board())
    return atomic_write_bytes(readme_path, updated)


def _init_temp_git(repo: Path) -> None:
    subprocess.check_call(["git", "init", "-b", "main"], cwd=str(repo), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.check_call(["git", "config", "user.name", "selftest"], cwd=str(repo))
    subprocess.check_call(["git", "config", "user.email", "selftest@example.com"], cwd=str(repo))


def _commit_all(repo: Path, msg: str) -> str:
    subprocess.check_call(["git", "add", "-A"], cwd=str(repo), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.check_call(["git", "commit", "-m", msg], cwd=str(repo), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=str(repo)).decode("ascii").strip()


def _base_shard(set_id: str, packages: List[Dict[str, Any]]) -> Dict[str, Any]:
    return {
        "schemaVersion": 1,
        "setId": set_id,
        "name": set_id,
        "goal": "test",
        "ownedState": "test",
        "boundary": "test",
        "subsets": [],
        "packages": packages,
    }


def run_selftest() -> int:
    """全程在独立 tempfile 沙盒内验证正反例，覆盖无 HEAD、DRAFT、门 2、冲突、过期提案、锁、DAG 与 CRLF 保真。"""
    with tempfile.TemporaryDirectory() as tmpdir:
        repo = Path(tmpdir) / "repo"
        state_dir = Path(tmpdir) / "state"
        repo.mkdir()
        state_dir.mkdir()
        old_base = os.environ.get(BASE_ENV)
        old_state = os.environ.get(STATE_HOME_ENV)
        os.environ[BASE_ENV] = ""
        os.environ[STATE_HOME_ENV] = str(state_dir)
        try:
            _init_temp_git(repo)
            (repo / DISPATCH_REL).mkdir(parents=True)
            (repo / DISPATCH_REL / SCHEMA_NAME).write_text("{}", encoding="utf-8")
            (repo / "docs/plans").mkdir(parents=True, exist_ok=True)
            # 刻意使用 CRLF + 无尾换行测试块外逐字节保真
            crlf_prefix = b"# Plans\r\n<!-- BEGIN GENERATED: task-dispatch -->\r\n"
            crlf_suffix = b"<!-- END GENERATED: task-dispatch -->\r\ntail-no-eol"
            (repo / README_REL).write_bytes(crlf_prefix + b"placeholder\r\n" + crlf_suffix)

            plan_rel = "docs/plans/sample-plan.md"
            (repo / plan_rel).write_text("# Sample Plan\n", encoding="utf-8")
            for sid in SETS:
                pkgs: List[Dict[str, Any]] = []
                if sid == "BEN":
                    pkgs.append({
                        "pkgId": "BEN-01",
                        "subsetId": None,
                        "planDoc": plan_rel,
                        "reviewDoc": None,
                        "goal": "draft pkg",
                        "gateStatus": "DRAFT",
                        "gate2": None,
                        "cards": [{
                            "cardId": "BEN-01-01",
                            "title": "draft card",
                            "state": "OPEN",
                            "from": plan_rel,
                            "dependsOn": [],
                            "exactWriteSet": [],
                            "owner": None,
                            "startedAt": None,
                            "evidence": None,
                            "blocker": None,
                        }],
                    })
                (repo / DISPATCH_REL / f"{sid}.json").write_text(
                    json.dumps(_base_shard(sid, pkgs), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
                )

            # 1. 无 HEAD 负例：全部命令须非零退出且零写入 README
            readme_before = (repo / README_REL).read_bytes()
            for args in (
                ["--root", str(repo), "--check"],
                ["--root", str(repo), "--ready"],
                ["--root", str(repo), "--conflicts"],
                ["--root", str(repo), "--packet", "BEN-01-01"],
            ):
                assert main(args) != 0, f"无 HEAD 时应拒绝：{args}"
            assert (repo / README_REL).read_bytes() == readme_before, "无 HEAD 失败时不得写入文件"

            # 2. 创建首个基线提交并测试 DRAFT + gate2: null
            base_sha = _commit_all(repo, "init")
            assert main(["--root", str(repo), "--write"]) == 0
            new_readme = (repo / README_REL).read_bytes()
            assert new_readme.startswith(crlf_prefix) and new_readme.endswith(crlf_suffix), "CRLF 块外字节受损"
            assert main(["--root", str(repo), "--check", "--ready", "--conflicts"]) == 0
            assert main(["--root", str(repo), "--packet", "BEN-01-01"]) != 0, "DRAFT 卡不得生成领取提议"

            # 3. 构造有效 Gate 2 审批并测试 READY / BLOCKED_DEP / BLOCKED_BY_WRI / claim / stale / done
            plan_blob = subprocess.check_output(["git", "rev-parse", f"{base_sha}:{plan_rel}"], cwd=str(repo)).decode("ascii").strip()
            ws1 = [{"mode": "New", "ref": "docs/a.md", "result": "create"}]
            ws2 = [{"mode": "New", "ref": "docs/A.md", "result": "create"}]  # 大小写撞车测试
            ws3 = [{"mode": "New", "ref": "docs/b.md", "result": "create"}]
            d1, d2, d3 = writeset_digest(ws1), writeset_digest(ws2), writeset_digest(ws3)
            decision_rel = "docs/plans/sample-gate2.md"
            (repo / decision_rel).write_text(
                "\n".join([
                    f"<!-- Gate2: GOV-01-01 {plan_blob} {d1} -->",
                    f"<!-- Gate2: GOV-01-02 {plan_blob} {d2} -->",
                    f"<!-- Gate2: GOV-01-03 {plan_blob} {d3} -->",
                ]) + "\n",
                encoding="utf-8",
            )
            gate_commit = _commit_all(repo, "gate2")
            gov_shard = _base_shard("GOV", [{
                "pkgId": "GOV-01",
                "subsetId": None,
                "planDoc": plan_rel,
                "reviewDoc": decision_rel,
                "goal": "gov pkg",
                "gateStatus": "GATE2_APPROVED",
                "gate2": {
                    "decisionRef": f"{gate_commit}:{decision_rel}#gate2",
                    "approvedPlanBlob": plan_blob,
                    "approvals": [
                        {"cardId": "GOV-01-01", "writeSetDigest": d1},
                        {"cardId": "GOV-01-02", "writeSetDigest": d2},
                        {"cardId": "GOV-01-03", "writeSetDigest": d3},
                    ],
                },
                "cards": [
                    {"cardId": "GOV-01-01", "title": "c1", "state": "OPEN", "from": plan_rel, "dependsOn": [], "exactWriteSet": ws1, "owner": None, "startedAt": None, "evidence": None, "blocker": None},
                    {"cardId": "GOV-01-02", "title": "c2", "state": "OPEN", "from": plan_rel, "dependsOn": [], "exactWriteSet": ws2, "owner": None, "startedAt": None, "evidence": None, "blocker": None},
                    {"cardId": "GOV-01-03", "title": "c3", "state": "OPEN", "from": plan_rel, "dependsOn": ["GOV-01-01"], "exactWriteSet": ws3, "owner": None, "startedAt": None, "evidence": None, "blocker": None},
                ],
            }])
            (repo / DISPATCH_REL / "GOV.json").write_text(json.dumps(gov_shard, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            _commit_all(repo, "add gov")
            snap = Snapshot(repo)
            assert snap.status["GOV-01-01"] == "READY"
            assert snap.status["GOV-01-02"] == "READY"
            assert snap.status["GOV-01-03"] == "BLOCKED_DEP"
            assert snap.status["BEN-01-01"] == "WAITING_GATE2"

            # 领取 GOV-01-01 → GOV-01-02 因大小写相同路径进入 BLOCKED_BY_WRI
            packet1 = snap.make_packet("GOV-01-01")
            packet2_stale = snap.make_packet("GOV-01-02")
            packet1["owner"] = {"thread": "t1", "worktree": "w1", "branch": "b1"}
            _apply_transition(repo, "GOV-01-01", packet1, claiming=True)
            snap_after_claim = Snapshot(repo)
            assert snap_after_claim.status["GOV-01-01"] == "ACTIVE"
            assert snap_after_claim.status["GOV-01-02"] == "BLOCKED_BY_WRI"

            # 过期提案必须被拒绝
            packet2_stale["owner"] = {"thread": "t2", "worktree": "w2", "branch": "b2"}
            try:
                _apply_transition(repo, "GOV-01-02", packet2_stale, claiming=True)
                raise AssertionError("过期提案未被拒绝")
            except DispatchError:
                pass

            # Windows/跨平台文件锁冲突负例
            with authority_lock(repo):
                try:
                    with authority_lock(repo):
                        raise AssertionError("重入/并发锁未被拒绝")
                except DispatchError:
                    pass

            # 完成 GOV-01-01 → 解锁 GOV-01-02 与 GOV-01-03
            _commit_all(repo, "claimed")
            impl_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=str(repo)).decode("ascii").strip()
            done_prop = Snapshot(repo).make_done_proposal("GOV-01-01")
            done_prop["evidence"] = {
                "integrationCommit": impl_sha,
                "commits": [impl_sha],
                "checks": [{"command": "selftest", "exitCode": 0, "ref": "inline"}],
                "docs": [],
            }
            _apply_transition(repo, "GOV-01-01", done_prop, claiming=False)
            snap_done = Snapshot(repo)
            assert snap_done.status["GOV-01-01"] == "DONE"
            assert snap_done.status["GOV-01-02"] == "READY"
            assert snap_done.status["GOV-01-03"] == "READY"

            # 4. DAG 成环负例
            gov_shard["packages"][0]["cards"][0]["dependsOn"] = ["GOV-01-03"]
            gov_shard["packages"][0]["cards"][0]["state"] = "OPEN"
            gov_shard["packages"][0]["cards"][0]["evidence"] = None
            (repo / DISPATCH_REL / "GOV.json").write_text(json.dumps(gov_shard, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            try:
                Snapshot(repo)
                raise AssertionError("DAG 成环未被拒绝")
            except DispatchError:
                pass
        finally:
            if old_base is None:
                os.environ.pop(BASE_ENV, None)
            else:
                os.environ[BASE_ENV] = old_base
            if old_state is None:
                os.environ.pop(STATE_HOME_ENV, None)
            else:
                os.environ[STATE_HOME_ENV] = old_state

    print("OK: task_dispatch selftest passed.")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="MindustryMCP 轻量化任务派发器")
    parser.add_argument("--root", default=str(REPO_ROOT), help="目标仓库根目录")
    parser.add_argument("--authority", default="", help="权威集成工作树绝对路径")
    parser.add_argument("--proposal", default="", help="claim/done 提案 JSON 路径")
    parser.add_argument("--write", action="store_true", help="刷新 docs/plans/README.md 受管看板")
    parser.add_argument("--check", action="store_true", help="校验分片、DAG 与受管看板一致性")
    parser.add_argument("--ready", action="store_true", help="输出可领取与全部卡派生状态")
    parser.add_argument("--conflicts", action="store_true", help="检查 ACTIVE 卡写集冲突")
    parser.add_argument("--packet", default="", help="为 READY 卡生成领取提议 JSON")
    parser.add_argument("--done-proposal", default="", help="为 ACTIVE 卡生成核销提议 JSON")
    parser.add_argument("--claim", default="", help="串行登记领取")
    parser.add_argument("--done", default="", help="串行登记核销")
    parser.add_argument("--selftest", action="store_true", help="在独立临时沙盒内运行全套自测")
    args = parser.parse_args(argv)

    if args.selftest:
        return run_selftest()

    root = Path(args.root).resolve()
    try:
        if args.claim or args.done:
            _require(bool(args.authority) and bool(args.proposal), "执行 --claim/--done 必须同时提供 --authority 与 --proposal")
            card_id = args.claim or args.done
            proposal = json.loads(Path(args.proposal).read_text(encoding="utf-8"))
            _apply_transition(Path(args.authority), card_id, proposal, claiming=bool(args.claim))
            print(f"OK: {card_id} 状态已更新")
            return 0

        snap = Snapshot(root)
        if args.packet:
            print(json.dumps(snap.make_packet(args.packet), ensure_ascii=False, indent=2))
            return 0
        if args.done_proposal:
            print(json.dumps(snap.make_done_proposal(args.done_proposal), ensure_ascii=False, indent=2))
            return 0
        if args.write:
            changed = _write_readme_board(root, snap)
            print("OK: 派发看板已更新" if changed else "OK: 派发看板无变化")
        if args.conflicts:
            if snap.conflicts:
                print(f"ERROR: 检测到 ACTIVE 写集冲突：{snap.conflicts}", file=sys.stderr)
                return 1
            print("OK: 无 ACTIVE 写集冲突")
        if args.check:
            readme_path = root / README_REL
            _require(readme_path.is_file(), f"缺少计划首页：{readme_path}")
            ok, err = check_managed_block_bytes(readme_path.read_bytes(), BOARD_BLOCK_ID, snap.render_board())
            _require(ok, err)
            print("OK: 派发分片、DAG 与受管看板检查通过")
        if args.ready:
            for cid in sorted(snap.cards.keys()):
                print(f"{cid}: {snap.status[cid]}")
        if not any((args.write, args.check, args.ready, args.conflicts)):
            parser.print_help()
            return 1
        return 0
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
