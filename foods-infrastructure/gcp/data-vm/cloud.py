#!/usr/bin/env python3
"""VM-only operations. Secret payloads stay in memory or root-owned tmpfs.

This module does not cut over Cloud Run or delete any managed source resource.
"""

import base64
import datetime as dt
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path("/opt/fudia-data")
DATA = Path("/srv/fudia-data")
RUNTIME = Path("/run/fudia-data")


def config():
    return json.loads((ROOT / "config.json").read_text())


def stamp():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def api(url, method="GET", body=None, content_type="application/json"):
    # Metadata token is never printed, passed in argv, or persisted.
    request = urllib.request.Request(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        headers={"Metadata-Flavor": "Google"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        token = json.load(response)["access_token"]
    data = json.dumps(body).encode() if isinstance(body, dict) else body
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Authorization": "Bearer " + token, "Content-Type": content_type},
    )
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def secret(name, version):
    c = config()
    url = f"https://secretmanager.googleapis.com/v1/projects/{c['project']}/secrets/{name}/versions/{version}:access"
    return base64.b64decode(json.loads(api(url))["payload"]["data"])


def publish(name, value):
    c = config()
    url = f"https://secretmanager.googleapis.com/v1/projects/{c['project']}/secrets/{name}:addVersion"
    response = json.loads(
        api(url, "POST", {"payload": {"data": base64.b64encode(value).decode()}})
    )
    return response["name"].rsplit("/", 1)[-1]


def publish_once(name, value):
    try:
        existing = secret(name, "1")
        if existing != value:
            raise RuntimeError(
                "Existing target secret differs; rotation requires an explicit version"
            )
        return "1"
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
    version = publish(name, value)
    if version != "1":
        raise RuntimeError("Unexpected target secret version")
    return version


def publish_connections(c, bundle):
    password = urllib.parse.quote(bundle["password"], safe="")
    url = f"postgres://postgres:{password}@{c['address']}:5432/postgres?sslmode=verify-full&sslrootcert=/var/run/secrets/postgres/ca.pem"
    versions = {
        "database": publish_once(c["databaseSecret"], url.encode()),
        "postgresCA": publish_once(c["databaseCASecret"], bundle["ca"].encode()),
        "redis": publish_once(
            c["redisSecret"],
            f"rediss://:{bundle['redisPassword']}@{c['address']}:6379/0".encode(),
        ),
        "redisCA": publish_once(c["redisCASecret"], bundle["ca"].encode()),
    }
    (ROOT / "secret-versions.json").write_text(json.dumps(versions))


def private_file(path, value, uid=999):
    path.write_bytes(value.encode() if isinstance(value, str) else value)
    path.chmod(0o600)
    os.chown(path, uid, uid)


def run(args, *, output=None, env=None):
    result = subprocess.run(
        args,
        stdout=output or subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        check=False,
    )
    if result.returncode:
        # Provider/psql error bodies may contain credentials, SQL or customer rows.
        raise RuntimeError(
            f"Command failed: {Path(args[0]).name} ({result.returncode}); no payload logged"
        )
    return result.stdout if output is None else b""


def runtime_bundle():
    c = config()
    return json.loads(secret(c["runtimeSecret"], c["runtimeVersion"]))


def initialize():
    c = config()
    try:
        publish_connections(c, runtime_bundle())
        print("Existing versioned runtime bundle retained")
        return
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
    RUNTIME.mkdir(mode=0o700, exist_ok=True)
    source = urllib.parse.urlsplit(
        secret(c["sourceDatabaseSecret"], c["sourceDatabaseVersion"]).decode()
    )
    if (
        source.username != "postgres"
        or source.path != "/postgres"
        or not source.password
    ):
        raise RuntimeError(
            "Source database identity differs from reviewed migration configuration"
        )
    run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:3072",
            "-nodes",
            "-days",
            "3650",
            "-subj",
            "/CN=Fudia dev data CA",
            "-keyout",
            str(RUNTIME / "ca.key"),
            "-out",
            str(RUNTIME / "ca.crt"),
        ]
    )
    run(
        [
            "openssl",
            "req",
            "-newkey",
            "rsa:3072",
            "-nodes",
            "-subj",
            "/CN=fudia-data-dev",
            "-keyout",
            str(RUNTIME / "server.key"),
            "-out",
            str(RUNTIME / "server.csr"),
        ]
    )
    (RUNTIME / "server.ext").write_text(
        f"subjectAltName=IP:{c['address']},IP:127.0.0.1,DNS:localhost,DNS:fudia-data-dev\n"
        "extendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n"
    )
    run(
        [
            "openssl",
            "x509",
            "-req",
            "-in",
            str(RUNTIME / "server.csr"),
            "-CA",
            str(RUNTIME / "ca.crt"),
            "-CAkey",
            str(RUNTIME / "ca.key"),
            "-CAcreateserial",
            "-days",
            "825",
            "-extfile",
            str(RUNTIME / "server.ext"),
            "-out",
            str(RUNTIME / "server.crt"),
        ]
    )
    bundle = {
        "password": urllib.parse.unquote(source.password),
        "redisPassword": secrets.token_urlsafe(48),
        "ca": (RUNTIME / "ca.crt").read_text(),
        "key": (RUNTIME / "server.key").read_text(),
        "certificate": (RUNTIME / "server.crt").read_text(),
    }
    version = publish(c["runtimeSecret"], json.dumps(bundle).encode())
    if version != c["runtimeVersion"]:
        raise RuntimeError(
            "Unexpected runtime bundle version; update the numeric configuration explicitly"
        )
    publish_connections(c, bundle)
    # CA private key is unnecessary after issuing the server certificate.
    (RUNTIME / "ca.key").unlink()
    print(
        "Runtime secrets generated and stored in Secret Manager; only numeric versions recorded"
    )


def materialize():
    c, b = config(), runtime_bundle()
    RUNTIME.mkdir(mode=0o750, exist_ok=True)
    RUNTIME.chmod(0o750)
    os.chown(RUNTIME, 0, 999)
    for name, value in [
        ("ca.crt", b["ca"]),
        ("server.crt", b["certificate"]),
        ("server.key", b["key"]),
        ("postgres-password", b["password"]),
    ]:
        private_file(RUNTIME / name, value)
    hba = (
        "local all all trust\nlocal replication postgres trust\n"
        f"hostssl all all {c['clientRange']} scram-sha-256\n"
        f"hostssl all all {c['subnetRange']} scram-sha-256\n"
        "hostssl all all 127.0.0.1/32 scram-sha-256\nhost all all 0.0.0.0/0 reject\n"
    )
    private_file(RUNTIME / "pg_hba.conf", hba)
    settings = {
        "listen_addresses": f"'{c['address']},127.0.0.1'",
        "port": "5432",
        "hba_file": "'/run/fudia-data/pg_hba.conf'",
        "ssl": "on",
        "ssl_cert_file": "'/run/fudia-data/server.crt'",
        "ssl_key_file": "'/run/fudia-data/server.key'",
        "ssl_min_protocol_version": "'TLSv1.2'",
        "password_encryption": "'scram-sha-256'",
        "shared_buffers": "'128MB'",
        "effective_cache_size": "'512MB'",
        "work_mem": "'4MB'",
        "maintenance_work_mem": "'64MB'",
        "max_connections": "60",
        "max_wal_senders": "3",
        "max_wal_size": "'512MB'",
        "min_wal_size": "'80MB'",
        "wal_compression": "on",
        "archive_mode": "on",
        "archive_timeout": "300",
        "archive_command": "'python3 /opt/fudia-data/cloud.py wal %p %f'",
        "log_statement": "'none'",
        "log_min_error_statement": "'panic'",
    }
    private_file(
        RUNTIME / "postgresql.conf",
        "\n".join(f"{k} = {v}" for k, v in settings.items()) + "\n",
    )
    redis = (
        f"bind 127.0.0.1 {c['address']}\nport 0\ntls-port 6379\n"
        "tls-cert-file /run/fudia-data/server.crt\ntls-key-file /run/fudia-data/server.key\n"
        "tls-ca-cert-file /run/fudia-data/ca.crt\ntls-auth-clients no\n"
        f"requirepass {b['redisPassword']}\ndir /data\n"
        "appendonly yes\nappendfsync everysec\nsave 300 1\nsave 60 1000\n"
        "maxmemory 256mb\nmaxmemory-policy noeviction\nprotected-mode yes\n"
    )
    private_file(RUNTIME / "redis.conf", redis)


def upload(path, object_name):
    c = config()
    name = urllib.parse.quote(object_name, safe="")
    url = f"https://storage.googleapis.com/upload/storage/v1/b/{c['backupBucket']}/o?uploadType=media&name={name}&ifGenerationMatch=0"
    try:
        api(url, "POST", path.read_bytes(), "application/octet-stream")
    except urllib.error.HTTPError as error:
        if error.code != 412:
            raise
        # A WAL retry must only accept an identical previously uploaded object.
        if download_bytes(object_name) != path.read_bytes():
            raise RuntimeError("Backup object collision") from None


def download_bytes(name):
    c = config()
    name = urllib.parse.quote(name, safe="")
    return api(
        f"https://storage.googleapis.com/storage/v1/b/{c['backupBucket']}/o/{name}?alt=media"
    )


def psql(
    query, database="postgres", source=False, snapshot=None, container="fudia-postgres"
):
    args = ["docker", "exec"]
    if source:
        args += ["-e", "PGPASSFILE=/run/fudia-data/source.pgpass"]
    args += [
        container,
        "psql",
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        database,
        "-At",
    ]
    if source:
        args += ["-h", "127.0.0.1", "-p", "55432"]
    if snapshot:
        if not re.fullmatch(r"[0-9A-F]+-[0-9A-F]+-[0-9]+", snapshot):
            raise ValueError("Invalid exported snapshot")
        query = (
            "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET TRANSACTION SNAPSHOT '"
            + snapshot
            + "'; "
            + query
            + " COMMIT;"
        )
        args += ["-q"]
    return run(args + ["-c", query]).decode().strip()


def counts(
    database="postgres", source=False, snapshot=None, container="fudia-postgres"
):
    queries = psql(
        "SELECT format('SELECT %L, count(*) FROM %I.%I;', schemaname || '.' || tablename, schemaname, tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename;",
        database,
        source,
        snapshot,
        container,
    )
    return psql(queries, database, source, snapshot, container)


def source_dump(label):
    if not re.fullmatch(r"[a-z][a-z0-9-]{0,40}", label):
        raise ValueError("Invalid copy label")
    c = config()
    source = urllib.parse.urlsplit(
        secret(c["sourceDatabaseSecret"], c["sourceDatabaseVersion"]).decode()
    )
    password = (
        urllib.parse.unquote(source.password).replace("\\", "\\\\").replace(":", "\\:")
    )
    private_file(
        RUNTIME / "source.pgpass", f"127.0.0.1:55432:postgres:postgres:{password}\n"
    )
    backup_dir = DATA / "backups" / (label + "-" + stamp())
    backup_dir.mkdir(mode=0o700)
    dump = backup_dir / "postgres.dump"
    # Keep one exported MVCC snapshot alive: counts must match the dump even
    # while the source app continues writing during the rehearsal.
    holder = subprocess.Popen(
        [
            "docker",
            "exec",
            "-i",
            "-e",
            "PGPASSFILE=/run/fudia-data/source.pgpass",
            "fudia-postgres",
            "psql",
            "-X",
            "-Atq",
            "-v",
            "ON_ERROR_STOP=1",
            "-h",
            "127.0.0.1",
            "-p",
            "55432",
            "-U",
            "postgres",
            "-d",
            "postgres",
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    assert holder.stdin is not None and holder.stdout is not None
    try:
        holder.stdin.write(
            b"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n"
        )
        holder.stdin.flush()
        snapshot = holder.stdout.readline().decode().strip()
        if not re.fullmatch(r"[0-9A-F]+-[0-9A-F]+-[0-9]+", snapshot):
            raise RuntimeError("Could not export a consistent source snapshot")
        with dump.open("wb") as output:
            run(
                [
                    "docker",
                    "exec",
                    "-e",
                    "PGPASSFILE=/run/fudia-data/source.pgpass",
                    "fudia-postgres",
                    "pg_dump",
                    "-h",
                    "127.0.0.1",
                    "-p",
                    "55432",
                    "-U",
                    "postgres",
                    "-d",
                    "postgres",
                    "--format=custom",
                    "--no-owner",
                    "--no-acl",
                    "--snapshot=" + snapshot,
                ],
                output=output,
            )
        manifest = {
            "directory": backup_dir.name,
            "sha256": hashlib.sha256(dump.read_bytes()).hexdigest(),
            "sourceCounts": counts(source=True, snapshot=snapshot),
            "sourceExtensions": psql(
                "SELECT extname FROM pg_extension ORDER BY extname;",
                source=True,
                snapshot=snapshot,
            ),
        }
    finally:
        if holder.poll() is None:
            holder.stdin.write(b"ROLLBACK;\n\\q\n")
            holder.stdin.flush()
        holder.communicate(timeout=30)
    (backup_dir / "manifest.json").write_text(json.dumps(manifest))
    upload(dump, f"migration/{backup_dir.name}/postgres.dump")
    upload(backup_dir / "manifest.json", f"migration/{backup_dir.name}/manifest.json")
    print(
        json.dumps(
            {
                "copy": backup_dir.name,
                "bytes": dump.stat().st_size,
                "sha256": manifest["sha256"],
            }
        )
    )


def fence_source(read_only):
    if read_only:
        query = (
            "ALTER DATABASE postgres SET default_transaction_read_only=on; "
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
            "WHERE datname='postgres' AND usename='postgres' AND pid<>pg_backend_pid();"
        )
    else:
        query = (
            "SET default_transaction_read_only=off; SET transaction_read_only=off; "
            "ALTER DATABASE postgres RESET default_transaction_read_only;"
        )
    psql(query, source=True)
    print(json.dumps({"sourceReadOnly": read_only}))


def restore(directory, database):
    if not re.fullmatch(r"(rehearsal|final)-[0-9TZ]+", directory) or database not in (
        "fudia_rehearsal",
        "postgres",
    ):
        raise ValueError("Invalid restore target")
    folder = DATA / "backups" / directory
    expected = json.loads((folder / "manifest.json").read_text())
    if database == "postgres" and (
        hashlib.sha256((folder / "postgres.dump").read_bytes()).hexdigest()
        != expected["sha256"]
    ):
        raise RuntimeError("Dump checksum mismatch")
    # Never drop a populated target. Final restore is only into an empty cluster.
    if (
        psql(
            "SELECT count(*) FROM pg_tables WHERE schemaname='public';",
            database if database == "postgres" else "postgres",
        )
        != "0"
    ):
        raise RuntimeError("Final target is not empty")
    if database == "fudia_rehearsal":
        psql("CREATE DATABASE fudia_rehearsal;")
    with (folder / "postgres.dump").open("rb") as input_file:
        result = subprocess.run(
            [
                "docker",
                "exec",
                "-i",
                "fudia-postgres",
                "pg_restore",
                "-U",
                "postgres",
                "-d",
                database,
                "--no-owner",
                "--no-acl",
                "--exit-on-error",
                "--single-transaction",
            ],
            stdin=input_file,
            capture_output=True,
            check=False,
        )
    if result.returncode:
        raise RuntimeError("Restore failed; no SQL or row payload logged")
    actual = counts(database)
    if actual != expected["sourceCounts"]:
        raise RuntimeError(
            "Restored table counts differ from the recorded source snapshot"
        )
    print(
        json.dumps(
            {
                "restored": database,
                "tablesVerified": len(actual.splitlines()),
                "sha256": expected["sha256"],
            }
        )
    )


def redis_command(*arguments):
    c, b = config(), runtime_bundle()
    context = ssl.create_default_context(cafile=str(RUNTIME / "ca.crt"))
    with context.wrap_socket(
        socket.create_connection((c["address"], 6379), timeout=15),
        server_hostname=c["address"],
    ) as connection:
        stream = connection.makefile("rb")

        def send(parts):
            encoded = [str(part).encode() for part in parts]
            connection.sendall(
                b"*"
                + str(len(encoded)).encode()
                + b"\r\n"
                + b"".join(
                    b"$" + str(len(part)).encode() + b"\r\n" + part + b"\r\n"
                    for part in encoded
                )
            )
            line = stream.readline()
            if line.startswith(b"-"):
                raise RuntimeError("Redis command rejected; no response payload logged")
            if line.startswith(b"$"):
                length = int(line[1:])
                if length < 0:
                    return b""
                value = stream.read(length)
                stream.read(2)
                return value
            return line[1:].strip()

        send(["AUTH", b["redisPassword"]])
        return send(arguments)


def redis_persistence():
    return dict(
        line.split(":", 1)
        for line in redis_command("INFO", "persistence").decode().splitlines()
        if ":" in line
    )


def restore_redis(object_name):
    if not re.fullmatch(r"migration/[a-z0-9TZ-]+\.rdb", object_name):
        raise ValueError("Invalid migration object")
    payload = download_bytes(object_name)
    staging = DATA / "backups" / ("redis-" + stamp() + ".rdb")
    staging.write_bytes(payload)
    image = next(
        line.split("=", 1)[1]
        for line in Path("/etc/fudia-data-images.env").read_text().splitlines()
        if line.startswith("REDIS_IMAGE=")
    )
    run(
        [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "--read-only",
            "--cap-drop=ALL",
            "-v",
            str(DATA / "backups") + ":/backups:ro",
            image,
            "redis-check-rdb",
            "/backups/" + staging.name,
        ]
    )
    # Keep the previous target directory for recovery; never remove the managed source.
    run(["docker", "stop", "fudia-redis"])
    previous = DATA / ("redis-before-" + stamp())
    (DATA / "redis").rename(previous)
    (DATA / "redis").mkdir(mode=0o750)
    os.chown(DATA / "redis", 999, 999)
    private_file(DATA / "redis" / "dump.rdb", payload)
    conf = RUNTIME / "redis.conf"
    private_file(conf, conf.read_text().replace("appendonly yes", "appendonly no"))
    run(["docker", "start", "fudia-redis"])
    for _ in range(60):
        try:
            if redis_command("PING") == b"PONG":
                break
        except (OSError, RuntimeError):
            time.sleep(1)
    else:
        raise RuntimeError("Redis restore did not become ready")
    redis_command("CONFIG", "SET", "appendonly", "yes")
    for _ in range(120):
        state = redis_persistence()
        if (
            state.get("aof_rewrite_in_progress") == "0"
            and state.get("aof_last_bgrewrite_status") == "ok"
        ):
            break
        time.sleep(1)
    else:
        raise RuntimeError("Redis AOF initialization did not finish")
    private_file(conf, conf.read_text().replace("appendonly no", "appendonly yes"))
    print(
        json.dumps(
            {
                "redisKeys": int(redis_command("DBSIZE")),
                "rdbSHA256": hashlib.sha256(payload).hexdigest(),
            }
        )
    )


def backup():
    label = stamp()
    folder = DATA / "backups" / ("backup-" + label)
    folder.mkdir(mode=0o700)
    with (folder / "postgres.dump").open("wb") as output:
        run(
            [
                "docker",
                "exec",
                "fudia-postgres",
                "pg_dump",
                "-U",
                "postgres",
                "-d",
                "postgres",
                "-Fc",
            ],
            output=output,
        )
    # A physical base plus continuously archived WAL retains point-in-time recovery.
    physical = "/var/lib/postgresql/backup-" + label
    run(
        [
            "docker",
            "exec",
            "fudia-postgres",
            "pg_basebackup",
            "-U",
            "postgres",
            "-D",
            physical,
            "-Ft",
            "-z",
            "-X",
            "stream",
            "--checkpoint=fast",
        ]
    )
    files = {}
    for path in (DATA / "postgres" / ("backup-" + label)).iterdir():
        files[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
        upload(path, f"postgres/base/{label}/{path.name}")
    manifest = folder / "manifest.json"
    manifest.write_text(json.dumps({"files": files, "counts": counts()}))
    upload(manifest, f"postgres/base/{label}/verification.json")
    upload(folder / "postgres.dump", f"postgres/logical/{label}.dump")
    old = int(redis_command("LASTSAVE"))
    if redis_persistence().get("rdb_bgsave_in_progress") != "1":
        redis_command("BGSAVE")
    for _ in range(120):
        state = redis_persistence()
        if (
            state.get("rdb_bgsave_in_progress") == "0"
            and state.get("rdb_last_bgsave_status") == "ok"
            and int(redis_command("LASTSAVE")) >= old
        ):
            break
        time.sleep(1)
    else:
        raise RuntimeError("Redis backup did not finish")
    upload(DATA / "redis" / "dump.rdb", f"redis/{label}.rdb")
    # Only our successful local backup folders; off-host copies are retained by GCS.
    base_root = (DATA / "postgres").resolve()
    local_base = (base_root / ("backup-" + label)).resolve()
    if local_base.parent != base_root:
        raise RuntimeError("Invalid local backup directory")
    shutil.rmtree(local_base)
    print(
        json.dumps(
            {
                "backup": label,
                "postgresPhysical": True,
                "postgresLogical": True,
                "redis": True,
            }
        )
    )


def verify_backup(label):
    if not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", label):
        raise ValueError("Invalid backup label")
    folder = DATA / "restore-check" / label
    folder.mkdir(parents=True, mode=0o700)
    manifest = json.loads(download_bytes(f"postgres/base/{label}/verification.json"))
    for name, digest in manifest["files"].items():
        if name not in ("base.tar.gz", "pg_wal.tar.gz", "backup_manifest"):
            raise ValueError("Unexpected base backup file")
        payload = download_bytes(f"postgres/base/{label}/{name}")
        if hashlib.sha256(payload).hexdigest() != digest:
            raise RuntimeError("Off-host backup checksum mismatch")
        (folder / name).write_bytes(payload)
    restored = folder / "cluster"
    restored.mkdir()
    with tarfile.open(folder / "base.tar.gz") as archive:
        archive.extractall(restored, filter="data")
    (restored / "pg_wal").mkdir(exist_ok=True)
    with tarfile.open(folder / "pg_wal.tar.gz") as archive:
        archive.extractall(restored / "pg_wal", filter="data")
    shutil.copyfile(folder / "backup_manifest", restored / "backup_manifest")
    for path in [restored, *restored.rglob("*")]:
        os.chown(path, 999, 999)
    restored.chmod(0o700)
    image = next(
        line.split("=", 1)[1]
        for line in Path("/etc/fudia-data-images.env").read_text().splitlines()
        if line.startswith("POSTGRES_IMAGE=")
    )
    run(
        [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "--user",
            "999:999",
            "--read-only",
            "-v",
            str(restored) + ":/verify:ro",
            image,
            "pg_verifybackup",
            "/verify",
        ]
    )
    name = "fudia-restore-check-" + label.lower()
    try:
        run(
            [
                "docker",
                "run",
                "-d",
                "--name",
                name,
                "--network",
                "host",
                "--user",
                "999:999",
                "--memory",
                "384m",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges:true",
                "--read-only",
                "--tmpfs",
                "/tmp",
                "--tmpfs",
                "/var/run/postgresql:uid=999,gid=999,mode=3775",
                "-v",
                str(restored) + ":/var/lib/postgresql/18/docker",
                "-v",
                str(RUNTIME) + ":/run/fudia-data:ro",
                "-e",
                "PGDATA=/var/lib/postgresql/18/docker",
                image,
                "postgres",
                "-c",
                "config_file=/run/fudia-data/postgresql.conf",
                "-c",
                "archive_mode=off",
                "-c",
                "listen_addresses=127.0.0.1",
                "-c",
                "port=55433",
                "-c",
                "shared_buffers=64MB",
            ]
        )
        for _ in range(60):
            result = subprocess.run(
                ["docker", "exec", name, "pg_isready", "-U", "postgres", "-p", "55433"],
                capture_output=True,
                check=False,
            )
            if result.returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError("Off-host restored cluster did not become ready")
        # Local socket uses the explicitly configured clone port.
        actual = (
            run(
                [
                    "docker",
                    "exec",
                    name,
                    "psql",
                    "-XAt",
                    "-U",
                    "postgres",
                    "-p",
                    "55433",
                    "-d",
                    "postgres",
                    "-c",
                    "SELECT count(*) FROM pg_tables WHERE schemaname='public';",
                ]
            )
            .decode()
            .strip()
        )
        print(
            json.dumps(
                {
                    "backupRestoredFromGCS": label,
                    "physicalChecksumsVerified": True,
                    "publicTables": actual,
                }
            )
        )
    finally:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, check=False)
        if folder.resolve().parent == (DATA / "restore-check").resolve():
            shutil.rmtree(folder)


def main():
    command = sys.argv[1]
    if command == "initialize":
        initialize()
    elif command == "materialize":
        materialize()
    elif command == "wal":
        if not re.fullmatch(
            r"[0-9A-F]{24}(?:\.[0-9A-F]{8}\.backup)?|[0-9A-F]{8}\.history", sys.argv[3]
        ):
            raise ValueError("Invalid WAL filename")
        upload(Path(sys.argv[2]), "postgres/wal/" + sys.argv[3])
    elif command == "source-dump":
        source_dump(sys.argv[2])
    elif command == "fence-source":
        fence_source(True)
    elif command == "unfence-source":
        fence_source(False)
    elif command == "restore":
        restore(sys.argv[2], sys.argv[3])
    elif command == "restore-redis":
        restore_redis(sys.argv[2])
    elif command == "backup":
        backup()
    elif command == "verify-backup":
        verify_backup(sys.argv[2])
    elif command == "status":
        print(
            json.dumps(
                {
                    "postgresVersion": psql("SHOW server_version;"),
                    "publicTables": psql(
                        "SELECT count(*) FROM pg_tables WHERE schemaname='public';"
                    ),
                    "redisKeys": int(redis_command("DBSIZE")),
                    "redisPing": redis_command("PING").decode(),
                }
            )
        )
    else:
        raise ValueError("Unknown command")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001 -- redact all provider/SQL payloads at the CLI boundary
        # No exception response body / argv: they can contain source SQL or secrets.
        print(
            f"Operation failed ({type(error).__name__}); no sensitive payload logged",
            file=sys.stderr,
        )
        sys.exit(1)
