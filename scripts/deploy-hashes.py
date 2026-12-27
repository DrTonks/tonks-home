"""Read-only batch verifier. The SSH command is fixed; data arrives on stdin."""
import hashlib
import json
import os
from pathlib import Path
import stat
import sys


def checksum(root, name):
    parts = name.split("/")
    if "\\" in name or any(part in {"", ".", ".."} for part in parts):
        raise ValueError("unsafe relative path")
    file = root.joinpath(*parts)
    try:
        for parent in reversed(file.parents):
            if not stat.S_ISDIR(parent.lstat().st_mode):
                raise ValueError("unsafe directory")
        before = file.lstat()
        if not stat.S_ISREG(before.st_mode):
            raise ValueError("unsafe file")
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
        with os.fdopen(os.open(file, flags), "rb") as stream:
            if not os.path.samestat(before, os.fstat(stream.fileno())):
                raise ValueError("changed during open")
            sha = hashlib.sha256()
            for block in iter(lambda: stream.read(262144), b""):
                sha.update(block)
            after = os.fstat(stream.fileno())
            if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                raise ValueError("changed during read")
            return sha.hexdigest()
    except FileNotFoundError:
        return None


try:
    request = json.load(sys.stdin.buffer)
    directory = Path(request["root"])
    if not directory.is_absolute() or ".." in directory.parts:
        raise ValueError("unsafe root")
    if request["locked"] and not stat.S_ISDIR((directory / ".tonks-deploy.lock").lstat().st_mode):
        raise ValueError("unverified lock")
    print(json.dumps([[name, checksum(directory, name)] for name in request["names"]]))
except (OSError, ValueError, TypeError, KeyError):
    # Signal unsafe targets separately from hosts without a shell or Python.
    sys.exit(42)
