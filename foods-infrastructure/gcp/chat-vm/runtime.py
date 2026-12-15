import base64
import datetime as dt
import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path("/run/fudia-chat")
DATA = Path("/srv/fudia-chat")
IMAGE_FILE = Path("/opt/fudia-chat/redis-image")


def metadata(path):
    request = urllib.request.Request(
        "http://metadata.google.internal/computeMetadata/v1/" + path,
        headers={"Metadata-Flavor": "Google"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return response.read().decode()


def cloud(url, method="GET", data=None, content_type="application/json", output=None):
    token = json.loads(metadata("instance/service-accounts/default/token"))[
        "access_token"
    ]
    body = json.dumps(data).encode() if isinstance(data, dict) else data
    headers = {"Authorization": "Bearer " + token, "Content-Type": content_type}
    if hasattr(body, "fileno"):
        headers["Content-Length"] = str(os.fstat(body.fileno()).st_size)
    request = urllib.request.Request(url, data=body, method=method, headers=headers)
    with urllib.request.urlopen(request, timeout=120) as response:
        if output is not None:
            shutil.copyfileobj(response, output, length=1024 * 1024)
            return b""
        return response.read()


def runtime(initialize=False):
    project = metadata("project/project-id")
    name = metadata("instance/attributes/chat-runtime-secret")
    url = f"https://secretmanager.googleapis.com/v1/projects/{project}/secrets/{name}"
    try:
        response = json.loads(cloud(url + "/versions/1:access"))
        return json.loads(base64.b64decode(response["payload"]["data"]))
    except urllib.error.HTTPError as error:
        if error.code != 404 or not initialize:
            raise
    value = {"redisPassword": secrets.token_urlsafe(48)}
    response = json.loads(
        cloud(
            url + ":addVersion",
            "POST",
            {
                "payload": {
                    "data": base64.b64encode(json.dumps(value).encode()).decode()
                }
            },
        )
    )
    if not response["name"].endswith("/versions/1"):
        raise RuntimeError("Unexpected secret version; refuse automatic rotation")
    return value


def materialize():
    value = runtime(initialize=True)
    ROOT.mkdir(mode=0o700, exist_ok=True)
    config = (
        "bind 0.0.0.0\nprotected-mode yes\nport 6379\ndir /data\n"
        "appendonly yes\nappendfsync everysec\naof-use-rdb-preamble yes\n"
        "maxmemory 384mb\nmaxmemory-policy noeviction\n"
        "save 900 1\nsave 300 10\nstop-writes-on-bgsave-error yes\nloglevel notice\n"
        "user default on #"
        + hashlib.sha256(value["redisPassword"].encode()).hexdigest()
        + " ~* &* +@all\n"
    )
    path = ROOT / "redis.conf"
    path.write_text(config)
    path.chmod(0o400)
    os.chown(path, 999, 999)
    ROOT.chmod(0o710)
    os.chown(ROOT, 0, 999)


def redis_command(*args):
    # AUTH stays on a local socket; never in argv, environment, logs or Git.
    def command(stream, *values):
        parts = [str(value).encode() for value in values]
        stream.write(
            b"*"
            + str(len(parts)).encode()
            + b"\r\n"
            + b"".join(
                b"$" + str(len(p)).encode() + b"\r\n" + p + b"\r\n" for p in parts
            )
        )
        stream.flush()
        line = stream.readline()
        if not line or line.startswith(b"-"):
            raise RuntimeError("Redis command rejected; details withheld")
        if line.startswith(b":"):
            return int(line[1:])
        if line.startswith(b"$"):
            length = int(line[1:])
            if length == -1:
                return None
            payload = stream.read(length)
            if len(payload) != length or stream.read(2) != b"\r\n":
                raise RuntimeError("Truncated Redis response")
            return payload
        return line.strip()

    with (
        socket.create_connection(("127.0.0.1", 6379), timeout=30) as connection,
        connection.makefile("rwb") as stream,
    ):
        command(stream, "AUTH", runtime()["redisPassword"])
        return command(stream, *args)


def backup(restore=False):
    import time

    started = redis_command("LASTSAVE")
    time.sleep(1.1)
    redis_command("BGSAVE")
    for _ in range(90):
        time.sleep(1)
        if redis_command("LASTSAVE") > started:
            break
    else:
        raise RuntimeError("Redis snapshot did not finish")
    bucket = metadata("instance/attributes/chat-backup-bucket")
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    snapshot = DATA / "redis/dump.rdb"
    name = f"redis/{stamp}/dump.rdb"
    encoded = urllib.parse.quote(name, safe="")
    with snapshot.open("rb") as source:
        expected = hashlib.file_digest(source, "sha256").digest()
        source.seek(0)
        cloud(
            f"https://storage.googleapis.com/upload/storage/v1/b/{bucket}/o?uploadType=media&name={encoded}&ifGenerationMatch=0",
            "POST",
            source,
            "application/octet-stream",
        )
    target = DATA / "backup-verify.rdb"
    try:
        with target.open("wb") as restored:
            cloud(
                f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/{encoded}?alt=media",
                output=restored,
            )
        with target.open("rb") as restored:
            if expected != hashlib.file_digest(restored, "sha256").digest():
                raise RuntimeError("Backup integrity mismatch")
        result = subprocess.run(
            [
                "docker",
                "run",
                "--rm",
                "--network=none",
                "--memory=256m",
                "--cpus=0.25",
                "-v",
                str(target) + ":/backup.rdb:ro",
                IMAGE_FILE.read_text().strip(),
                "redis-check-rdb",
                "/backup.rdb",
            ],
            capture_output=True,
            check=False,
            timeout=120,
        )
        if result.returncode:
            raise RuntimeError("Redis backup format check failed")
        if restore:
            restore_command = (
                "redis-server --port 0 --unixsocket /tmp/restore.sock "
                "--pidfile /tmp/restore.pid --logfile /tmp/restore.log "
                '--dir /data --dbfilename dump.rdb --appendonly no --save "" --daemonize yes '
                '&& test "$(redis-cli -s /tmp/restore.sock PING)" = PONG '
                "&& redis-cli -s /tmp/restore.sock SHUTDOWN NOSAVE"
            )
            result = subprocess.run(
                [
                    "docker",
                    "run",
                    "--rm",
                    "--network=none",
                    "--read-only",
                    "--cap-drop=ALL",
                    "--security-opt=no-new-privileges",
                    "--memory=256m",
                    "--cpus=0.25",
                    "--tmpfs",
                    "/tmp:rw,nosuid,noexec,size=16m",
                    "-v",
                    str(target) + ":/data/dump.rdb:ro",
                    IMAGE_FILE.read_text().strip(),
                    "sh",
                    "-ec",
                    restore_command,
                ],
                capture_output=True,
                check=False,
                timeout=120,
            )
            if result.returncode:
                raise RuntimeError("Isolated Redis backup restore failed")
    finally:
        target.unlink(missing_ok=True)
    verification = " and isolated restore passed" if restore else ""
    (DATA / "last-verified-backup").write_text(stamp + "\n")
    print("Backup uploaded, downloaded and RDB verified" + verification + ": " + name)


if __name__ == "__main__":
    try:
        if sys.argv[1] == "materialize":
            materialize()
        elif sys.argv[1] == "backup":
            backup()
        elif sys.argv[1] == "backup-restore":
            backup(restore=True)
        elif sys.argv[1] == "check":
            if redis_command("PING") != b"+PONG":
                raise RuntimeError("Unexpected Redis response")
            print("Redis authenticated PING: OK")
        else:
            raise ValueError("Unknown operation")
    except (
        OSError,
        ValueError,
        RuntimeError,
        KeyError,
        subprocess.SubprocessError,
    ) as error:
        print("Chat VM operation failed: " + type(error).__name__, file=sys.stderr)
        sys.exit(1)
