"""Assemble and independently check the allowlisted static Pages artifact."""
import io
import json
import re
import sys
import tarfile
from pathlib import Path

from privacy_gate import ROOT, ALLOWLIST_PATH, MANIFEST_PATH, digest_bytes, scan_text


def record(data):
    return {"bytes": len(data), "sha256": digest_bytes(data)}


def manifest():
    rules = json.loads(ALLOWLIST_PATH.read_text())
    return rules, {item["path"]: item for item in json.loads(MANIFEST_PATH.read_text())["files"]}


def build(output, commit):
    if not __debug__:
        raise RuntimeError("Packaging requires verification to be enabled")
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("invalid commit")
    rules, approved = manifest()
    expected = {name: (ROOT / name).read_bytes() for name in rules["pages_files"]}
    for name, data in expected.items():
        assert name in rules["allowed_files"] and not (ROOT / name).is_symlink()
        assert record(data) == {k: approved[name][k] for k in ("bytes", "sha256")}
    expected["release.json"] = json.dumps(
        {"commit": commit, "files": {name: record(data) for name, data in expected.items()}},
        sort_keys=True, separators=(",", ":")).encode()
    assert not scan_text("release.json", expected["release.json"].decode(), set(), set())
    directories = {"."} | {"./" + str(Path(name).parent) for name in expected if "/" in name}
    with tarfile.open(output, "w", format=tarfile.USTAR_FORMAT) as tar:
        for name in sorted(directories):
            item = tarfile.TarInfo(name)
            item.type, item.mode = tarfile.DIRTYPE, 0o755
            tar.addfile(item)
        for name, data in sorted(expected.items()):
            item = tarfile.TarInfo("./" + name)
            item.size, item.mode = len(data), 0o644
            tar.addfile(item, io.BytesIO(data))
    with tarfile.open(output, "r:") as tar:
        assert sorted(tar.getnames()) == sorted(directories | {"./" + name for name in expected})
        for item in tar:
            assert not (item.uid or item.gid or item.uname or item.gname or item.pax_headers or item.mtime)
            if item.name in directories:
                assert item.isdir() and item.mode == 0o755
            else:
                assert item.isreg() and item.mode == 0o644
                assert tar.extractfile(item).read() == expected[item.name.removeprefix("./")]
    print(f"Verified Pages archive with {len(expected)} files")


if __name__ == "__main__":
    build(Path(sys.argv[1]), sys.argv[2])
