import json
import hashlib
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from threading import Thread
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from integration_api import Config, IntegrationError, IntegrationService, make_handler, numeric_tensor


class IntegrationApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        env = {
            "TOKEN_FACTORY_OPEN_BASE": "https://factory.invalid/sci/api/v1/open",
            "TENSORLAB_CALLBACK_SECRET": "callback-secret-for-tests-123456",
            "TENSORLAB_RESULT_KEY": "result-secret-for-tests-123456789",
            "DONGHUA_DATA_URL_TEMPLATE": "https://donghua.invalid/datasets/{dataset_id}/versions/{version}",
            "TENSORLAB_INTEGRATION_DATA_DIR": str(self.root / "jobs"),
            "TENSORLAB_INTEGRATION_WORKERS": "1",
        }
        self.config = Config(env)
        self.published = []

        def fetcher(dataset_id, version, expected_sha256=None, max_bytes=None):
            return b"1,2\n3,4\n", "a" * 64, "text/csv"

        def publisher(context, package_path, manifest):
            self.published.append((context["run_no"], package_path.read_bytes(), manifest))
            return {"output_dataset_id": "OUT-" + context["run_no"]}

        self.service = IntegrationService(self.config, fetcher=fetcher, publisher=publisher,
                                          progress_reporter=lambda *args: None,
                                          failure_reporter=lambda *args: None)

    def tearDown(self):
        self.service._executor.shutdown(wait=True, cancel_futures=True)
        self.tmp.cleanup()

    def payload(self, run_no="RUN-TEST-1"):
        return {
            "run_no": run_no,
            "task_no": "TASK-TEST-1",
            "run_token": "per-run-token-test-123456",
            "api_base": self.config.factory_base,
            "inputs_path": "/tool-runs/" + run_no + "/inputs",
            "params": {"dataset_id": "DH-1", "dataset_version": "v1", "data_format": "csv-matrix",
                       "source_ref": "donghua:DH-1"},
        }

    def wait_done(self, run_no):
        end = time.time() + 5
        while time.time() < end:
            state = self.service.status(run_no)
            if state["status"] in ("succeeded", "failed"):
                return state
            time.sleep(0.01)
        future = self.service._futures.get(run_no)
        detail = repr(self.service.status(run_no))
        if future and future.done():
            import traceback
            detail += " future=" + repr(future.exception()) + " frames=" + repr(traceback.extract_tb(future.exception().__traceback__))
        self.fail("integration job did not finish in time: " + detail)

    def test_numeric_tensor_conversion_and_rejection(self):
        tensor, shape, elements = numeric_tensor(b"1,2\n3,4\n", "csv-matrix")
        self.assertEqual(shape, [2, 2])
        self.assertEqual(elements, 4)
        self.assertEqual(len(tensor), 16)
        with self.assertRaises(IntegrationError):
            numeric_tensor(b"1,2\n3\n", "csv-matrix")
        with self.assertRaises(IntegrationError):
            numeric_tensor(b"[[1,NaN]]", "json-matrix")

    def test_run_fetches_converts_publishes_and_exposes_result(self):
        accepted = self.service.submit(self.payload())
        self.assertTrue(accepted["accepted"])
        state = self.wait_done("RUN-TEST-1")
        if state["status"] != "succeeded":
            self.fail(repr(state))
        result = self.service.get_result("RUN-TEST-1")
        self.assertEqual(result["output_dataset_id"], "OUT-RUN-TEST-1")
        self.assertEqual(result["manifest"]["output"]["shape"], [2, 2])
        self.assertEqual(result["metering"]["billing"]["status"], "pending_token_factory")
        self.assertEqual(len(self.published), 1)
        with zipfile.ZipFile(self.root / "jobs" / "RUN-TEST-1" / "tensorlab-output.zip") as archive:
            self.assertIn("tensor.f32", archive.namelist())
            self.assertIn("lineage.json", archive.namelist())
            self.assertEqual(len(archive.read("tensor.f32")), 16)
        persisted = json.loads((self.root / "jobs" / "RUN-TEST-1" / "job.json").read_text("utf-8"))
        self.assertNotIn("run_token", persisted)

    def test_idempotency_and_run_conflict(self):
        self.service.submit(self.payload())
        self.assertTrue(self.service.submit(self.payload())["replayed"])
        changed = self.payload()
        changed["idempotency_key"] = "different-key"
        with self.assertRaises(IntegrationError):
            self.service.submit(changed)

    def test_cross_run_exact_tensor_reuse(self):
        self.service.submit(self.payload("RUN-REUSE-1"))
        first = self.wait_done("RUN-REUSE-1")
        self.assertEqual(first["status"], "succeeded")
        self.service.submit(self.payload("RUN-REUSE-2"))
        second = self.wait_done("RUN-REUSE-2")
        self.assertEqual(second["status"], "succeeded")
        result = self.service.get_result("RUN-REUSE-2")
        self.assertTrue(result["manifest"]["tool"]["reuse"]["hit"])
        self.assertEqual(result["metering"]["processing"]["reused_resources"], 1)

    def test_dataset_reference_can_be_resolved_from_factory_inputs(self):
        env = {"TOKEN_FACTORY_OPEN_BASE": self.config.factory_base,
               "TENSORLAB_CALLBACK_SECRET": self.config.callback_secret,
               "TENSORLAB_RESULT_KEY": self.config.result_key,
               "DONGHUA_DATA_URL_TEMPLATE": "https://donghua.invalid/datasets/{dataset_id}/versions/{version}",
               "TENSORLAB_INTEGRATION_DATA_DIR": str(self.root / "factory-input-jobs")}
        observed = []
        service = IntegrationService(Config(env),
                                     fetcher=lambda dataset_id, version, *_: (observed.append((dataset_id, version)) or (b"1,2\n", "c" * 64, "text/csv")),
                                     publisher=lambda *args: {"dataset_id": "OUT-RESOLVED"},
                                     progress_reporter=lambda *args: None,
                                     factory_input_loader=lambda context: {"task_closed": False, "datasets": [{
                                         "dataset": {"id": 12, "catalog_no": "CAT-12", "source_ref": "DH-12", "version": "v4"},
                                         "files": [{"file_name": "matrix.csv", "sha256": "c" * 64}]}]})
        try:
            payload = self.payload("RUN-RESOLVED-1")
            payload["params"].pop("dataset_id")
            payload["params"].pop("dataset_version")
            service.submit(payload)
            state = self.wait_done_with(service, "RUN-RESOLVED-1")
            self.assertEqual(state["status"], "succeeded")
            self.assertEqual(observed, [("DH-12", "v4")])
        finally:
            service._executor.shutdown(wait=True, cancel_futures=True)

    def wait_done_with(self, service, run_no):
        end = time.time() + 5
        while time.time() < end:
            state = service.status(run_no)
            if state["status"] in ("succeeded", "failed"):
                return state
            time.sleep(0.01)
        self.fail("integration job did not finish in time")

    def test_donghua_binary_api_fetch_and_auth(self):
        observed = {}

        class DonghuaHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                observed["path"] = self.path
                observed["auth"] = self.headers.get("Authorization")
                body = b"1,2\n3,4\n"
                self.send_response(200)
                self.send_header("Content-Type", "text/csv")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), DonghuaHandler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            origin = "http://127.0.0.1:" + str(server.server_port)
            env = {"TOKEN_FACTORY_OPEN_BASE": self.config.factory_base,
                   "TENSORLAB_CALLBACK_SECRET": self.config.callback_secret,
                   "TENSORLAB_RESULT_KEY": self.config.result_key,
                   "DONGHUA_DATA_URL_TEMPLATE": origin + "/datasets/{dataset_id}/versions/{version}",
                   "DONGHUA_API_KEY": "donghua-test-secret",
                   "TENSORLAB_INTEGRATION_DATA_DIR": str(self.root / "donghua-jobs")}
            service = IntegrationService(Config(env), fetcher=lambda *args: (b"x", "0" * 64, "text/csv"),
                                         publisher=lambda *args: {"dataset_id": "OUT"},
                                         progress_reporter=lambda *args: None)
            try:
                raw, digest, content_type = service.fetch_donghua("DH A", "v 1")
                self.assertEqual(raw, b"1,2\n3,4\n")
                self.assertEqual(digest, hashlib.sha256(raw).hexdigest())
                self.assertEqual(content_type, "text/csv")
                self.assertEqual(observed["path"], "/datasets/DH%20A/versions/v%201")
                self.assertEqual(observed["auth"], "Bearer donghua-test-secret")
            finally:
                service._executor.shutdown(wait=True, cancel_futures=True)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_factory_multipart_publish_uses_run_token_and_idempotency(self):
        captured = {}

        class FactoryHandler(BaseHTTPRequestHandler):
            def do_POST(self):
                captured["path"] = self.path
                captured["token"] = self.headers.get("X-Run-Token")
                captured["idem"] = self.headers.get("Idempotency-Key")
                captured["ctype"] = self.headers.get("Content-Type")
                captured["body"] = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                body = json.dumps({"code": 0, "message": "ok", "data": {"output_dataset_id": "OUT-1"}}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), FactoryHandler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            origin = "http://127.0.0.1:" + str(server.server_port)
            env = {"TOKEN_FACTORY_OPEN_BASE": origin + "/sci/api/v1/open",
                   "TENSORLAB_CALLBACK_SECRET": self.config.callback_secret,
                   "TENSORLAB_RESULT_KEY": self.config.result_key,
                   "DONGHUA_DATA_URL_TEMPLATE": "https://donghua.invalid/{dataset_id}/{version}",
                   "TENSORLAB_INTEGRATION_DATA_DIR": str(self.root / "factory-jobs")}
            service = IntegrationService(Config(env), fetcher=lambda *args: (b"x", "0" * 64, "text/csv"),
                                         publisher=lambda *args: {"dataset_id": "OUT"},
                                         progress_reporter=lambda *args: None)
            try:
                package = self.root / "result.zip"
                package.write_bytes(b"PK-test-result")
                context = {"run_no": "RUN-OUT-1", "run_token": "run-token-test-123456"}
                result = service.publish_factory(context, package, {"schema": "tensorlab-output-1"})
                self.assertEqual(result["output_dataset_id"], "OUT-1")
                self.assertEqual(captured["path"], "/sci/api/v1/open/tool-runs/RUN-OUT-1/output")
                self.assertEqual(captured["token"], context["run_token"])
                self.assertEqual(captured["idem"], "tensorlab-RUN-OUT-1")
                self.assertIn("multipart/form-data; boundary=", captured["ctype"])
                self.assertIn(b"tensorlab-output.zip", captured["body"])
            finally:
                service._executor.shutdown(wait=True, cancel_futures=True)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_http_callback_auth_and_result_key(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.service))
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = "http://127.0.0.1:" + str(server.server_port)
        try:
            body = json.dumps(self.payload()).encode()
            req = Request(base + "/run", data=body, headers={"Content-Type": "application/json"}, method="POST")
            with self.assertRaises(HTTPError) as err:
                urlopen(req)
            self.assertEqual(err.exception.code, 401)
            req = Request(base + "/run", data=body, headers={"Content-Type": "application/json",
                                                              "X-Tool-Callback-Token": self.config.callback_secret}, method="POST")
            with urlopen(req) as response:
                self.assertEqual(response.status, 200)
            state = self.wait_done("RUN-TEST-1")
            self.assertEqual(state["status"], "succeeded")
            req = Request(base + "/api/v1/tensorlab/runs/RUN-TEST-1/result",
                          headers={"X-TensorLab-Result-Key": self.config.result_key})
            with urlopen(req) as response:
                envelope = json.loads(response.read())
            self.assertEqual(envelope["data"]["output_dataset_id"], "OUT-RUN-TEST-1")
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
