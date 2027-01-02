# -*- coding: utf-8 -*-
"""使用临时 Git 仓和真实项目入口验证三种写动作，禁止接触业务总账。"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

from devkit.dispatch import DispatchError, Snapshot, writeset_digest
from devkit.dispatch import _base_shard, _commit_all, _init_temp_git
import task_dispatch as project


class AdapterTest(unittest.TestCase):
    def test_project_entry(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            root = base / "repo"
            root.mkdir()
            _init_temp_git(root)
            config = root / ".devkit.json"
            shutil.copyfile(project.REPO_ROOT / config.name, config)
            entry = root / "tools/data/task_dispatch.py"
            entry.parent.mkdir(parents=True)
            shutil.copyfile(project.__file__, entry)
            folder = root / project.DISPATCH_REL
            folder.mkdir(parents=True)
            (folder / project.SCHEMA_NAME).write_text("{}", encoding="utf8")
            for key in project.SETS:
                (folder / (key + ".json")).write_text(json.dumps(_base_shard(key, [])), encoding="utf8")
            board = root / project.README_REL
            board.write_text("<!-- BEGIN GENERATED: task-dispatch -->\nold\n"
                             "<!-- END GENERATED: task-dispatch -->\n", encoding="utf8")
            # 构造独立门 2 锚点，绝不复用当前生产卡的批准或核销证据。
            plan = "docs/plans/test.md"
            (root / plan).write_text("test\n", encoding="utf8")
            _commit_all(root, "docs(test): 初始化")
            blob = subprocess.check_output(["git", "rev-parse", "HEAD:" + plan], cwd=root).decode().strip()
            ws = [{"mode": "New", "ref": "docs/a.md", "result": "create"}]
            digest = writeset_digest(ws)
            decision = "docs/plans/review.md"
            card_id = "GOV-01-01"
            (root / decision).write_text(f"<!-- Gate2: {card_id} {blob} {digest} -->\n", encoding="utf8")
            gate = _commit_all(root, "docs(test): 批准")
            card = dict(cardId=card_id, title="test", state="OPEN", dependsOn=[], exactWriteSet=ws,
                        owner=None, startedAt=None, evidence=None, blocker=None, **{"from": plan})
            package = dict(pkgId="GOV-01", subsetId=None, planDoc=plan, reviewDoc=decision,
                           goal="test", gateStatus="GATE2_APPROVED", cards=[card],
                           gate2=dict(decisionRef=f"{gate}:{decision}#gate2", approvedPlanBlob=blob,
                                      approvals=[dict(cardId=card_id, writeSetDigest=digest)]))
            shard = folder / "GOV.json"
            shard.write_text(json.dumps(_base_shard("GOV", [package])), encoding="utf8")
            _commit_all(root, "add(test): 登记")
            env = dict(os.environ, PYTHONUTF8="1", LOCALAPPDATA=tmp, XDG_STATE_HOME=tmp)
            env.pop(project.BASE_ENV, None)
            env.pop(project.STATE_HOME_ENV, None)

            def invoke(*args, bare=False, code=0):
                command = ["-m", "devkit", "dispatch"] if bare else [str(entry)]
                result = subprocess.run([sys.executable, "-B", *command, *args], cwd=root,
                                        env=env, capture_output=True, timeout=45)
                self.assertEqual(result.returncode, code, result.stderr.decode("utf8", "replace"))
                if bare:
                    self.assertIn(b"adapter_only", result.stderr)
                return result.stdout

            prop = base / "proposal.json"
            tail = [card_id, "--authority", str(root), "--proposal", str(prop)]
            # 裸写必须在读取提案或创建锁之前拒绝，且分片和看板完全不变。
            before = (board.read_bytes(), shard.read_bytes())
            invoke("--write", bare=True, code=1)
            for action in ("--claim", "--done"):
                invoke(action, *tail, bare=True, code=1)
            self.assertEqual(before, (board.read_bytes(), shard.read_bytes()))
            self.assertFalse(list(base.rglob("*.lock")))
            invoke("--write", "--check")
            invoke("--write", "--config", str(config), code=1)
            invoke("--write", "--root", tmp, code=1)
            packet = json.loads(invoke("--packet", card_id))
            packet["owner"] = dict(thread="demo", worktree="test", branch="test")
            prop.write_text(json.dumps(packet), encoding="utf8")
            with mock.patch.dict(os.environ, env, clear=True):
                with project.authority_lock(root):
                    invoke("--claim", *tail, code=1)
                    invoke("--write", code=1)
                    with self.assertRaises(DispatchError), project.authority_lock(root):
                        pass
                invoke("--claim", *tail)
                self.assertEqual(Snapshot(root).status[card_id], "ACTIVE")
                sha = _commit_all(root, "test(gov): 领取")
                done = json.loads(invoke("--done-proposal", card_id))
                done["evidence"] = dict(integrationCommit=sha, commits=[sha], docs=[],
                                        checks=[dict(command="test", exitCode=0, ref="inline")])
                prop.write_text(json.dumps(done), encoding="utf8")
                env[project.STATE_HOME_ENV] = str(base / "shared")
                invoke("--done", *tail)
                self.assertEqual(Snapshot(root).status[card_id], "DONE")
                invoke("--check", "--conflicts")


if __name__ == "__main__":
    unittest.main()
