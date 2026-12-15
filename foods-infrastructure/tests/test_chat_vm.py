import base64
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location(
    "chat_vm", Path(__file__).parents[1] / "gcp/chat-vm/runtime.py"
)
vm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vm)


class ChatVMTests(unittest.TestCase):
    def test_daily_backup_does_not_start_a_second_redis_and_rehearsal_is_bounded(self):
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder)
            (data / "redis").mkdir()
            (data / "redis/dump.rdb").write_bytes(b"snapshot")
            image = data / "image"
            image.write_text("redis@sha256:fixture")

            def cloud(*args, **kwargs):
                if "output" in kwargs:
                    kwargs["output"].write(b"snapshot")
                return b"{}"

            for restore in (False, True):
                with (
                    patch.object(vm, "DATA", data),
                    patch.object(vm, "IMAGE_FILE", image),
                    patch.object(vm, "metadata", return_value="bucket"),
                    patch.object(vm, "redis_command", side_effect=[100, b"+OK", 101]),
                    patch.object(vm, "cloud", side_effect=cloud),
                    patch("time.sleep"),
                    patch.object(vm.subprocess, "run") as run,
                    patch("builtins.print"),
                ):
                    run.return_value.returncode = 0
                    vm.backup(restore=restore)
                    self.assertEqual(run.call_count, 2 if restore else 1)
                    for call in run.call_args_list:
                        self.assertIn("--network=none", call.args[0])
                        self.assertIn("--memory=256m", call.args[0])
                        self.assertEqual(call.kwargs["timeout"], 120)

    def test_truncated_bulk_response_is_rejected(self):
        stream = MagicMock()
        stream.readline.side_effect = [b"+OK\r\n", b"$10\r\n"]
        stream.read.return_value = b"short"
        connection = MagicMock()
        connection.makefile.return_value.__enter__.return_value = stream
        with (
            patch.object(vm.socket, "create_connection") as connect,
            patch.object(vm, "runtime", return_value={"redisPassword": "private"}),
        ):
            connect.return_value.__enter__.return_value = connection
            with self.assertRaisesRegex(RuntimeError, "Truncated"):
                vm.redis_command("GET", "probe")

    def test_restarts_reuse_exact_secret_version_without_rotating(self):
        payload = base64.b64encode(
            json.dumps({"redisPassword": "private"}).encode()
        ).decode()
        with (
            patch.object(vm, "metadata", return_value="resource"),
            patch.object(
                vm,
                "cloud",
                return_value=json.dumps({"payload": {"data": payload}}).encode(),
            ) as cloud,
        ):
            self.assertEqual(vm.runtime(initialize=True)["redisPassword"], "private")
            self.assertEqual(cloud.call_count, 1)
            self.assertTrue(cloud.call_args.args[0].endswith("/versions/1:access"))

    def test_permission_denial_never_generates_replacement_credentials(self):
        with (
            patch.object(vm, "metadata", return_value="resource"),
            patch.object(
                vm, "cloud", side_effect=HTTPError("url", 403, "private", {}, None)
            ),
            patch.object(vm.secrets, "token_urlsafe") as generate,
        ):
            with self.assertRaises(HTTPError):
                vm.runtime(initialize=True)
            generate.assert_not_called()

    def test_initialization_refuses_unexpected_secret_version(self):
        with (
            patch.object(vm, "metadata", return_value="resource"),
            patch.object(
                vm,
                "cloud",
                side_effect=[
                    HTTPError("url", 404, "absent", {}, None),
                    b'{"name":"secret/versions/2"}',
                ],
            ),
            self.assertRaisesRegex(RuntimeError, "Unexpected secret version"),
        ):
            vm.runtime(initialize=True)

    def test_materialized_config_contains_only_password_hash_and_noeviction(self):
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(vm, "ROOT", Path(folder)),
            patch.object(
                vm, "runtime", return_value={"redisPassword": "private-password"}
            ),
            patch.object(vm.os, "chown", create=True),
        ):
            vm.materialize()
            value = (Path(folder) / "redis.conf").read_text()
            self.assertNotIn("private-password", value)
            self.assertIn(hashlib.sha256(b"private-password").hexdigest(), value)
            self.assertIn("maxmemory-policy noeviction", value)
            self.assertIn("appendfsync everysec", value)

    def test_authentication_failure_never_sends_business_command_or_error_body(self):
        stream = MagicMock()
        stream.readline.return_value = b"-ERR private-password\r\n"
        connection = MagicMock()
        connection.makefile.return_value.__enter__.return_value = stream
        with (
            patch.object(vm.socket, "create_connection") as connect,
            patch.object(
                vm, "runtime", return_value={"redisPassword": "private-password"}
            ),
        ):
            connect.return_value.__enter__.return_value = connection
            with self.assertRaises(RuntimeError) as result:
                vm.redis_command("BGSAVE")
            self.assertNotIn("private-password", str(result.exception))
            self.assertEqual(stream.write.call_count, 1)
            self.assertNotIn(b"BGSAVE", stream.write.call_args.args[0])
            self.assertEqual(connect.call_args.args[0], ("127.0.0.1", 6379))

    def test_corrupt_download_blocks_success_and_cleans_local_verification(self):
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder)
            (data / "redis").mkdir()
            (data / "redis/dump.rdb").write_bytes(b"original-snapshot")

            def cloud(*args, **kwargs):
                if "output" in kwargs:
                    kwargs["output"].write(b"corrupt")
                return b"{}"

            with (
                patch.object(vm, "DATA", data),
                patch.object(vm, "metadata", return_value="bucket"),
                patch.object(vm, "redis_command", side_effect=[100, b"+OK", 101]),
                patch.object(vm, "cloud", side_effect=cloud),
                patch("time.sleep"),
                patch.object(vm.subprocess, "run") as run,
                patch("builtins.print") as output,
            ):
                with self.assertRaisesRegex(RuntimeError, "integrity mismatch"):
                    vm.backup()
                run.assert_not_called()
                output.assert_not_called()
                self.assertFalse((data / "backup-verify.rdb").exists())


if __name__ == "__main__":
    unittest.main()
