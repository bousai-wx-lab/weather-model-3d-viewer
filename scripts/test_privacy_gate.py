"""Exercise rejected content and Git objects in an independent synthetic repository."""
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

import privacy_gate as gate


def check():
    rules = json.loads(gate.ALLOWLIST_PATH.read_text())
    identity = rules["allowed_git_identities"][0]
    decoder = "draco/draco_decoder_gltf.wasm"
    wasm = (gate.ROOT / decoder).read_bytes()
    record = next(r for r in rules["allowed_binary_assets"] if r["path"] == decoder)
    assert not gate.validate_binary_asset(decoder, wasm, record)
    changed = wasm[:-1] + bytes([wasm[-1] ^ 1])
    assert gate.validate_binary_asset(decoder, changed, dict(record, sha256=gate.digest_bytes(changed)))
    assert gate.validate_binary_asset("om-codec/om_file_format.web.wasm", wasm, record)
    parent = os.environ.get("RUNNER_TEMP") or str(gate.ROOT.parent / "private")
    with tempfile.TemporaryDirectory(prefix="privacy-fixture-", dir=parent) as tmp, patch.object(gate, "ROOT", Path(tmp)):
        git = gate.run_git
        git(["init", "-q", "-b", "main"])
        for key, value in (("user.name", identity["name"]), ("user.email", identity["email"]), ("commit.gpgsign", "false")):
            git(["config", "--local", key, value])
        (gate.ROOT / "404.html").write_text("fixture")
        git(["add", "404.html"])
        git(["commit", "-qm", "Safe fixture"])
        assert not gate.validate_git(rules)
        (gate.ROOT / "unknown.txt").write_text("fixture")
        assert any("not allowlisted" in item for item in gate.validate_worktree(rules))
        head = git(["rev-parse", "HEAD"]).stdout.strip()
        git(["config", "--local", "user.email", "synthetic" + "@" + "example.invalid"])
        (gate.ROOT / "試験").write_text("fixture")
        git(["add", "試験"])
        git(["update-index", "--chmod=+x", "試験"])
        git(["commit", "-qm", "Rejected fixture"])
        bad = git(["rev-parse", "HEAD"]).stdout.strip()
        git(["update-ref", "refs/heads/main", head.decode(), bad.decode()])
        index = git(["pack-objects", ".git/objects/pack/pack"], input_bytes=bad + b"\n").stdout.strip().decode()
        (gate.ROOT / ".git" / "objects" / bad[:2].decode() / bad[2:].decode()).unlink()
        issues = gate.validate_git(rules)
        assert any("identity" in item for item in issues)
        assert any("mode" in item for item in issues)
        pack = gate.ROOT / ".git" / "objects" / "pack" / f"pack-{index}.pack"
        pack.chmod(0o600)
        pack.write_bytes(b"invalid pack")
        assert gate.validate_git(rules)
    print("Privacy regression fixtures passed")


if __name__ == "__main__":
    check()
