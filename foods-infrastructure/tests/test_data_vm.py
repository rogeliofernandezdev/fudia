import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location(
    "data_vm", Path(__file__).parents[1] / "gcp" / "data-vm" / "cloud.py"
)
vm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vm)


class DataVMTests(unittest.TestCase):
    def test_write_fence_targets_only_the_managed_source(self):
        with patch.object(vm, "psql") as query, patch("builtins.print"):
            vm.fence_source(True)
            self.assertTrue(query.call_args.kwargs["source"])
            self.assertIn("default_transaction_read_only=on", query.call_args.args[0])
            vm.fence_source(False)
            self.assertTrue(query.call_args.kwargs["source"])
            self.assertIn(
                "RESET default_transaction_read_only", query.call_args.args[0]
            )

    def test_failed_commands_do_not_disclose_provider_or_sql_payloads(self):
        failure = subprocess.CompletedProcess(
            ["psql"], 1, b"", b"postgres://private-password@db"
        )
        with (
            patch.object(vm.subprocess, "run", return_value=failure),
            self.assertRaises(RuntimeError) as result,
        ):
            vm.run(["psql", "--private-argument"])
        self.assertNotIn("private-password", str(result.exception))
        self.assertNotIn("private-argument", str(result.exception))

    def test_final_restore_refuses_a_populated_database(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            folder = root / "backups" / "final-20261210T140000Z"
            folder.mkdir(parents=True)
            (folder / "postgres.dump").write_bytes(b"test-copy")
            (folder / "manifest.json").write_text(
                json.dumps(
                    {
                        "sha256": hashlib.sha256(b"test-copy").hexdigest(),
                        "sourceCounts": "",
                    }
                )
            )
            with (
                patch.object(vm, "DATA", root),
                patch.object(vm, "psql", return_value="1"),
                patch.object(vm, "run") as run,
            ):
                with self.assertRaisesRegex(RuntimeError, "not empty"):
                    vm.restore(folder.name, "postgres")
                run.assert_not_called()

    def test_invalid_restore_paths_never_access_cloud_or_files(self):
        for name in (
            "../source.rdb",
            "migration/../../source.rdb",
            "postgres/source.rdb",
        ):
            with patch.object(vm, "download_bytes") as download:
                with self.assertRaises(ValueError):
                    vm.restore_redis(name)
                download.assert_not_called()
        with (
            patch.object(vm, "upload") as upload,
            patch.object(sys, "argv", ["cloud.py", "wal", "/tmp/file", "../../file"]),
        ):
            with self.assertRaises(ValueError):
                vm.main()
            upload.assert_not_called()

    def test_wal_retry_accepts_only_identical_off_host_bytes(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "wal"
            path.write_bytes(b"wal-data")
            collision = HTTPError(
                "https://storage.googleapis.com", 412, "exists", {}, None
            )
            with (
                patch.object(
                    vm, "config", return_value={"backupBucket": "private-backups"}
                ),
                patch.object(vm, "api", side_effect=collision),
            ):
                with patch.object(vm, "download_bytes", return_value=b"wal-data"):
                    vm.upload(path, "postgres/wal/file")
                with (
                    patch.object(vm, "download_bytes", return_value=b"different-data"),
                    self.assertRaisesRegex(RuntimeError, "collision"),
                ):
                    vm.upload(path, "postgres/wal/file")

    def test_bootstrap_does_not_silently_replace_an_existing_connection(self):
        with (
            patch.object(vm, "secret", return_value=b"existing"),
            patch.object(vm, "publish") as publish,
        ):
            self.assertEqual(vm.publish_once("connection", b"existing"), "1")
            with self.assertRaises(RuntimeError):
                vm.publish_once("connection", b"replacement")
            publish.assert_not_called()


if __name__ == "__main__":
    unittest.main()
