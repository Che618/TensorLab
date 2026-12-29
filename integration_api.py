"""Token Factory / Donghua adapter service for TensorLab.

This service is opt-in and separate from the browser demo. It accepts a platform
tool callback, fetches one authorized dataset from Donghua, validates/transforms a
numeric matrix, publishes one result dataset to the Token Factory, and exposes a
read-only result endpoint for authorized consumers.
"""
from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import io
import json
import math
import os
import re
import secrets
import struct
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from urllib.request import HTTPRedirectHandler, build_opener
import zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUN_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$")


class IntegrationError(Exception):
    def __init__(self, code: str, message: str, http_status: int = 400):
        super().__init__(message)
        self.code = code
        self.http_status = http_status


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_NO_REDIRECT = build_opener(_NoRedirect)


def _json_bytes(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def _safe_id(value, label="identifier") -> str:
    value = str(value or "")
    if not RUN_RE.fullmatch(value):
        raise IntegrationError("INVALID_" + label.upper(), label + " format is invalid")
    return value


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _atomic_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".pending-", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(_json_bytes(value))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass


def numeric_tensor(raw: bytes, data_format: str):
    """Convert a rectangular numeric CSV or JSON matrix to little-endian float32.

    This is a generic structural conversion. It does not interpret scientific units
    or claim domain-specific quality. Unsupported formats fail closed.
    """
    try:
        if data_format == "json-matrix":
            value = json.loads(raw.decode("utf-8"))
            if isinstance(value, dict):
                value = value.get("values")
            rows = value
        elif data_format == "csv-matrix":
            text = raw.decode("utf-8-sig")
            rows = list(csv.reader(io.StringIO(text)))
        else:
            raise IntegrationError("UNSUPPORTED_DATA_FORMAT", "data_format must be csv-matrix or json-matrix")
    except IntegrationError:
        raise
    except Exception as exc:
        raise IntegrationError("INPUT_PARSE_FAILED", "input is not valid " + data_format) from exc
    if not isinstance(rows, list) or not rows or not all(isinstance(row, (list, tuple)) for row in rows):
        raise IntegrationError("INPUT_SHAPE_INVALID", "input must be a non-empty rectangular matrix")
    width = len(rows[0])
    if width < 1 or any(len(row) != width for row in rows):
        raise IntegrationError("INPUT_SHAPE_INVALID", "input rows must have the same non-zero width")
    vals = []
    for row in rows:
        for item in row:
            if isinstance(item, bool):
                raise IntegrationError("INPUT_VALUE_INVALID", "boolean values are not accepted as tensor numbers")
            try:
                number = float(item)
            except (TypeError, ValueError) as exc:
                raise IntegrationError("INPUT_VALUE_INVALID", "matrix contains a non-numeric value") from exc
            if not math.isfinite(number):
                raise IntegrationError("INPUT_VALUE_INVALID", "matrix contains a non-finite value")
            vals.append(number)
    try:
        tensor = struct.pack("<" + "f" * len(vals), *vals)
    except (OverflowError, struct.error) as exc:
        raise IntegrationError("INPUT_VALUE_INVALID", "matrix value is outside float32 range") from exc
    return tensor, [len(rows), width], len(vals)


class Config:
    def __init__(self, env=None):
        e = os.environ if env is None else env
        self.bind = e.get("TENSORLAB_INTEGRATION_BIND", "127.0.0.1")
        self.port = int(e.get("TENSORLAB_INTEGRATION_PORT", "8766"))
        self.factory_base = e.get("TOKEN_FACTORY_OPEN_BASE", "").rstrip("/")
        self.factory_open_key = e.get("TOKEN_FACTORY_OPEN_KEY", "")
        self.callback_secret = e.get("TENSORLAB_CALLBACK_SECRET", "")
        self.result_key = e.get("TENSORLAB_RESULT_KEY", "")
        self.donghua_url_template = e.get("DONGHUA_DATA_URL_TEMPLATE", "")
        self.donghua_api_key = e.get("DONGHUA_API_KEY", "")
        self.donghua_auth_header = e.get("DONGHUA_AUTH_HEADER", "Authorization")
        self.donghua_auth_scheme = e.get("DONGHUA_AUTH_SCHEME", "Bearer")
        self.allowed_donghua_origins = {x.strip() for x in e.get("DONGHUA_ALLOWED_ORIGINS", "").split(",") if x.strip()}
        self.data_dir = Path(e.get("TENSORLAB_INTEGRATION_DATA_DIR", str(ROOT / "records" / "integration"))).resolve()
        self.max_input_bytes = int(e.get("TENSORLAB_MAX_INPUT_BYTES", str(90 * 1024 * 1024)))
        self.timeout = int(e.get("TENSORLAB_HTTP_TIMEOUT", "60"))
        self.workers = int(e.get("TENSORLAB_INTEGRATION_WORKERS", "2"))
        self.max_runs = int(e.get("TENSORLAB_MAX_ACTIVE_RUNS", "8"))
        self.callback_path = e.get("TENSORLAB_CALLBACK_PATH", "/run")
        if not self.callback_path.startswith("/") or self.callback_path.startswith("//"):
            raise ValueError("TENSORLAB_CALLBACK_PATH must be an absolute path")
        if self.factory_base:
            u = urllib.parse.urlparse(self.factory_base)
            if u.scheme not in ("http", "https") or not u.netloc or u.username or u.password:
                raise ValueError("TOKEN_FACTORY_OPEN_BASE must be an http(s) base URL without embedded credentials")

    def validate_service(self):
        missing = [name for name, value in (("TOKEN_FACTORY_OPEN_BASE", self.factory_base),
                                             ("TENSORLAB_CALLBACK_SECRET", self.callback_secret),
                                             ("TENSORLAB_RESULT_KEY", self.result_key),
                                             ("DONGHUA_DATA_URL_TEMPLATE", self.donghua_url_template)) if not value]
        if missing:
            raise SystemExit("Missing required environment variables: " + ", ".join(missing))
        if len(self.callback_secret) < 24 or len(self.result_key) < 24:
            raise SystemExit("Callback and result secrets must each contain at least 24 characters")
        if self.port < 1 or self.port > 65535 or self.workers < 1 or self.max_runs < 1:
            raise SystemExit("Invalid port or concurrency configuration")


class IntegrationService:
    def __init__(self, config: Config, fetcher=None, publisher=None, progress_reporter=None, failure_reporter=None,
                 factory_input_loader=None):
        self.config = config
        self.fetcher = fetcher or self.fetch_donghua
        self.publisher = publisher or self.publish_factory
        self.progress_reporter = progress_reporter
        self.failure_reporter = failure_reporter
        self.factory_input_loader = factory_input_loader
        self._lock = threading.RLock()
        self._record_lock = threading.RLock()
        self._active = set()
        self._futures = {}
        self._executor = ThreadPoolExecutor(max_workers=config.workers, thread_name_prefix="tensorlab-tool")
        config.data_dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(config.data_dir, 0o700)
        except OSError:
            pass

    def _job_path(self, run_no):
        return self.config.data_dir / run_no / "job.json"

    def _load(self, run_no):
        with self._record_lock:
            path = self._job_path(run_no)
            if not path.is_file():
                return None
            try:
                return json.loads(path.read_text("utf-8"))
            except Exception as exc:
                raise IntegrationError("JOB_RECORD_CORRUPT", "stored job record cannot be read", 500) from exc

    def _save(self, job):
        with self._record_lock:
            _atomic_json(self._job_path(job["run_no"]), job)

    def _cache_path(self):
        return self.config.data_dir / "tensor-cache.json"

    def _cache_get(self, cache_key):
        with self._record_lock:
            try:
                index = json.loads(self._cache_path().read_text("utf-8"))
            except FileNotFoundError:
                return None
            except Exception:
                # Corrupt cache index is ignored; the data is recomputed and the index rebuilt.
                return None
            entry = index.get(cache_key)
            if not isinstance(entry, dict):
                return None
            run_no, filename = entry.get("run_no"), entry.get("file_name")
            if not isinstance(run_no, str) or not RUN_RE.fullmatch(run_no) or filename != "tensor.f32":
                return None
            path = self.config.data_dir / run_no / filename
            try:
                data = path.read_bytes()
            except OSError:
                return None
            if _sha(data) != entry.get("sha256"):
                return None
            return data, entry

    def _cache_put(self, cache_key, run_no, data, checksum, shape, elements):
        with self._record_lock:
            try:
                index = json.loads(self._cache_path().read_text("utf-8"))
                if not isinstance(index, dict):
                    index = {}
            except Exception:
                index = {}
            index[cache_key] = {"run_no": run_no, "file_name": "tensor.f32", "sha256": checksum,
                                "shape": shape, "elements": elements, "updated_at": time.time()}
            _atomic_json(self._cache_path(), index)

    def status(self, run_no):
        job = self._load(run_no)
        if not job:
            raise IntegrationError("RUN_NOT_FOUND", "run was not found", 404)
        return {k: job.get(k) for k in ("run_no", "task_no", "status", "progress", "progress_message", "created_at", "updated_at", "error", "result")}

    def submit(self, payload):
        if not isinstance(payload, dict):
            raise IntegrationError("INVALID_REQUEST", "request body must be a JSON object")
        run_no = _safe_id(payload.get("run_no"), "run_no")
        task_no = _safe_id(payload.get("task_no"), "task_no")
        token = payload.get("run_token")
        if not isinstance(token, str) or not 16 <= len(token) <= 512:
            raise IntegrationError("INVALID_RUN_TOKEN", "run_token is missing or invalid")
        api_base = payload.get("api_base")
        if not isinstance(api_base, str) or api_base.rstrip("/") != self.config.factory_base:
            raise IntegrationError("FACTORY_BASE_MISMATCH", "callback api_base does not match configured factory base", 403)
        inputs_path = payload.get("inputs_path")
        if not isinstance(inputs_path, str) or not inputs_path.startswith("/tool-runs/") or ".." in inputs_path:
            raise IntegrationError("INVALID_INPUTS_PATH", "inputs_path must be a platform tool-runs path")
        params = payload.get("params", {})
        try:
            params_size = len(_json_bytes(params)) if isinstance(params, dict) else 65537
        except (TypeError, ValueError):
            params_size = 65537
        if not isinstance(params, dict) or params_size > 65536:
            raise IntegrationError("INVALID_PARAMS", "params must be a JSON object no larger than 64 KiB")
        dataset_id = str(params.get("dataset_id", "")) or None
        version = str(params.get("dataset_version", "")) or None
        if dataset_id and len(dataset_id) > 128 or version and len(version) > 128:
            raise IntegrationError("INVALID_DATASET_REF", "dataset_id and dataset_version must be no longer than 128 characters")
        data_format = params.get("data_format", "csv-matrix")
        if data_format not in ("csv-matrix", "json-matrix"):
            raise IntegrationError("UNSUPPORTED_DATA_FORMAT", "data_format must be csv-matrix or json-matrix")
        idem = payload.get("idempotency_key") or ("tensorlab-" + run_no)
        if not isinstance(idem, str) or not 1 <= len(idem) <= 128:
            raise IntegrationError("INVALID_IDEMPOTENCY_KEY", "idempotency_key must contain 1–128 characters")
        with self._lock:
            old = self._load(run_no)
            if old:
                if old.get("idempotency_key") != idem:
                    raise IntegrationError("RUN_ALREADY_EXISTS", "run_no already exists with another idempotency key", 409)
                return {"accepted": True, "replayed": True, "run_no": run_no, "status": old["status"]}
            if run_no in self._active or len(self._active) >= self.config.max_runs:
                raise IntegrationError("TOOL_BUSY", "active run limit reached", 429)
            job = {"schema": "tensorlab-integration-job-1", "run_no": run_no, "task_no": task_no,
                   "dataset_id": dataset_id, "dataset_version": version, "source_ref": params.get("source_ref"),
                   "expected_sha256": params.get("sha256"), "data_format": data_format,
                   "metering_profile": params.get("metering_profile"), "idempotency_key": idem,
                   "status": "queued", "progress": 0, "progress_message": "queued", "created_at": time.time(),
                   "updated_at": time.time(), "error": None, "result": None}
            self._save(job)
            self._active.add(run_no)
            # Do not persist run_token, signed URLs, raw input, or platform secrets.
            context = {"run_no": run_no, "task_no": task_no, "run_token": token, "inputs_path": inputs_path}
            self._futures[run_no] = self._executor.submit(self._execute, job, context)
        return {"accepted": True, "replayed": False, "run_no": run_no, "status": "queued"}

    def _update(self, job, status=None, progress=None, message=None, error=None, result=None):
        if status is not None:
            job["status"] = status
        if progress is not None:
            job["progress"] = max(0, min(100, int(progress)))
        if message is not None:
            job["progress_message"] = message[:255]
        if error is not None:
            job["error"] = error
        if result is not None:
            job["result"] = result
        job["updated_at"] = time.time()
        self._save(job)

    def fetch_donghua(self, dataset_id, version, expected_sha256=None, max_bytes=None):
        encoded_id = urllib.parse.quote(dataset_id, safe="")
        encoded_version = urllib.parse.quote(version, safe="")
        try:
            url = self.config.donghua_url_template.format(dataset_id=encoded_id, version=encoded_version)
        except (KeyError, ValueError) as exc:
            raise IntegrationError("DONGHUA_URL_TEMPLATE_INVALID", "Donghua URL template must use {dataset_id} and {version}", 500) from exc
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.username or parsed.password:
            raise IntegrationError("DONGHUA_URL_INVALID", "Donghua URL is not a safe absolute URL", 500)
        if self.config.allowed_donghua_origins and parsed.scheme + "://" + parsed.netloc not in self.config.allowed_donghua_origins:
            raise IntegrationError("DONGHUA_ORIGIN_DENIED", "Donghua URL origin is not allow-listed", 403)
        headers = {"Accept": "application/octet-stream, application/json"}
        if self.config.donghua_api_key:
            prefix = self.config.donghua_auth_scheme.strip()
            headers[self.config.donghua_auth_header] = (prefix + " " if prefix else "") + self.config.donghua_api_key
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with _NO_REDIRECT.open(req, timeout=self.config.timeout) as response:
                data = response.read((max_bytes or self.config.max_input_bytes) + 1)
                if len(data) > (max_bytes or self.config.max_input_bytes):
                    raise IntegrationError("INPUT_TOO_LARGE", "Donghua input exceeds configured size limit", 413)
                content_type = response.headers.get("Content-Type", "").lower()
                if "json" in content_type:
                    try:
                        envelope = json.loads(data.decode("utf-8"))
                    except Exception:
                        envelope = None
                    if isinstance(envelope, dict) and envelope.get("code") not in (None, 0):
                        raise IntegrationError("DONGHUA_API_ERROR", str(envelope.get("message", "Donghua API returned an error"))[:500], 502)
                    if isinstance(envelope, dict) and isinstance(envelope.get("data"), dict) and isinstance(envelope["data"].get("content_base64"), str):
                        info = envelope["data"]
                        try:
                            data = base64.b64decode(info["content_base64"], validate=True)
                        except (ValueError, base64.binascii.Error) as exc:
                            raise IntegrationError("DONGHUA_CONTENT_INVALID", "Donghua content_base64 is invalid", 502) from exc
                        if info.get("size_bytes") is not None and len(data) != int(info["size_bytes"]):
                            raise IntegrationError("INPUT_SIZE_MISMATCH", "Donghua file size did not match metadata", 422)
                        if not expected_sha256 and info.get("sha256"):
                            expected_sha256 = info["sha256"]
                    elif isinstance(envelope, dict) and isinstance(envelope.get("data"), dict) and envelope["data"].get("download_url"):
                        info = envelope["data"]
                        download_url = str(info["download_url"])
                        download_parsed = urllib.parse.urlparse(download_url)
                        download_origin = download_parsed.scheme + "://" + download_parsed.netloc
                        api_origin = parsed.scheme + "://" + parsed.netloc
                        if download_parsed.scheme not in ("http", "https") or not download_parsed.netloc or download_parsed.username or download_parsed.password:
                            raise IntegrationError("DONGHUA_DOWNLOAD_URL_INVALID", "Donghua returned an invalid download URL", 502)
                        if download_origin != api_origin and download_origin not in self.config.allowed_donghua_origins:
                            raise IntegrationError("DONGHUA_DOWNLOAD_ORIGIN_DENIED", "Donghua download URL origin is not allow-listed", 502)
                        download_headers = {"Accept": "application/octet-stream"}
                        # Do not forward the API key across origins.
                        if download_origin == api_origin and self.config.donghua_api_key:
                            download_headers[self.config.donghua_auth_header] = (self.config.donghua_auth_scheme.strip() + " " if self.config.donghua_auth_scheme.strip() else "") + self.config.donghua_api_key
                        download_req = urllib.request.Request(download_url, headers=download_headers, method="GET")
                        try:
                            with _NO_REDIRECT.open(download_req, timeout=self.config.timeout) as download_response:
                                data = download_response.read((max_bytes or self.config.max_input_bytes) + 1)
                                content_type = download_response.headers.get("Content-Type", "").lower()
                        except urllib.error.HTTPError as exc:
                            raise IntegrationError("DONGHUA_DOWNLOAD_FAILED", "Donghua file endpoint returned HTTP " + str(exc.code), 502) from exc
                        if info.get("size_bytes") is not None and len(data) != int(info["size_bytes"]):
                            raise IntegrationError("INPUT_SIZE_MISMATCH", "Donghua file size did not match metadata", 422)
                        if not expected_sha256 and info.get("sha256"):
                            expected_sha256 = info["sha256"]
                if len(data) > (max_bytes or self.config.max_input_bytes):
                    raise IntegrationError("INPUT_TOO_LARGE", "Donghua input exceeds configured size limit", 413)
                if not data:
                    raise IntegrationError("EMPTY_INPUT", "Donghua returned an empty input file", 502)
        except urllib.error.HTTPError as exc:
            raise IntegrationError("DONGHUA_HTTP_ERROR", "Donghua returned HTTP " + str(exc.code), 502) from exc
        except urllib.error.URLError as exc:
            raise IntegrationError("DONGHUA_UNAVAILABLE", "Donghua data endpoint is unavailable", 502) from exc
        actual = _sha(data)
        if expected_sha256 and not hmac.compare_digest(actual.lower(), str(expected_sha256).lower()):
            raise IntegrationError("INPUT_HASH_MISMATCH", "Donghua input SHA-256 did not match the requested digest", 422)
        return data, actual, content_type

    def _factory_request(self, method, path, token, body=None, idem=None, content_type="application/json"):
        url = self.config.factory_base + "/" + path.lstrip("/")
        headers = {"Accept": "application/json"}
        if token:
            headers["X-Run-Token"] = token
        elif self.config.factory_open_key:
            headers["X-Open-Key"] = self.config.factory_open_key
        if idem:
            headers["Idempotency-Key"] = idem
        if body is not None:
            headers["Content-Type"] = content_type
        req = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with _NO_REDIRECT.open(req, timeout=self.config.timeout) as response:
                raw = response.read(2 * 1024 * 1024)
                try:
                    value = json.loads(raw.decode("utf-8"))
                except Exception as exc:
                    raise IntegrationError("FACTORY_BAD_RESPONSE", "Token Factory returned non-JSON response", 502) from exc
                if not isinstance(value, dict) or value.get("code") != 0:
                    raise IntegrationError("FACTORY_REJECTED", str(value.get("message", "Token Factory rejected request"))[:500], 502)
                return value.get("data", {})
        except urllib.error.HTTPError as exc:
            raise IntegrationError("FACTORY_HTTP_ERROR", "Token Factory returned HTTP " + str(exc.code), 502) from exc
        except urllib.error.URLError as exc:
            raise IntegrationError("FACTORY_UNAVAILABLE", "Token Factory endpoint is unavailable", 502) from exc

    def publish_factory(self, context, package_path, result_meta):
        meta = {"meta": {"title": "TensorLab 张量处理结果 " + context["run_no"],
                         "summary": "张量产物、来源映射、处理计量与评估状态；金额由 Token 工厂核算",
                         "format": "zip", "modality": "tensor"}, "source": {"type": "files"}}
        boundary = "----TensorLab" + secrets.token_hex(18)
        body = bytearray()
        def field(name, data, filename=None, ctype="application/octet-stream"):
            body.extend(("--" + boundary + "\r\n").encode())
            if filename:
                safe_name = filename.replace('"', "")
                body.extend((f'Content-Disposition: form-data; name="{name}"; filename="{safe_name}"\r\n').encode())
                body.extend(("Content-Type: " + ctype + "\r\n\r\n").encode())
            else:
                body.extend((f'Content-Disposition: form-data; name="{name}"\r\n').encode())
                body.extend(b"Content-Type: application/json\r\n\r\n")
            body.extend(data)
            body.extend(b"\r\n")
        field("meta", _json_bytes(meta))
        size = package_path.stat().st_size
        if size > 90 * 1024 * 1024:
            raise IntegrationError("OUTPUT_TOO_LARGE", "output ZIP exceeds the documented 90 MiB per-file limit", 413)
        field("file", package_path.read_bytes(), "tensorlab-output.zip", "application/zip")
        body.extend(("--" + boundary + "--\r\n").encode())
        if len(body) > 360 * 1024 * 1024:
            raise IntegrationError("OUTPUT_TOO_LARGE", "multipart body exceeds the documented 360 MiB limit", 413)
        path = "/tool-runs/" + urllib.parse.quote(context["run_no"], safe="") + "/output"
        return self._factory_request("POST", path, context["run_token"], bytes(body),
                                     "tensorlab-" + context["run_no"], "multipart/form-data; boundary=" + boundary)

    def _progress(self, context, amount, message):
        if self.progress_reporter:
            return self.progress_reporter(context, amount, message)
        path = "/tool-runs/" + urllib.parse.quote(context["run_no"], safe="") + "/progress"
        self._factory_request("POST", path, context["run_token"], _json_bytes({"progress": int(amount), "message": message[:255]}))

    def _resolve_dataset(self, job, context):
        if job.get("dataset_id") and job.get("dataset_version"):
            return
        if self.factory_input_loader:
            response = self.factory_input_loader(context)
        else:
            response = self._factory_request("GET", context["inputs_path"], context["run_token"])
        if not isinstance(response, dict) or response.get("task_closed"):
            raise IntegrationError("FACTORY_INPUTS_CLOSED", "Token Factory input task is closed or malformed", 409)
        datasets = response.get("datasets")
        if not isinstance(datasets, list) or len(datasets) != 1 or not isinstance(datasets[0], dict):
            raise IntegrationError("FACTORY_INPUTS_CARDINALITY", "v1 integration requires exactly one input dataset", 400)
        entry = datasets[0]
        ds = entry.get("dataset") if isinstance(entry.get("dataset"), dict) else entry
        source_ref = ds.get("source_ref") or ds.get("donghua_dataset_id") or ds.get("catalog_no")
        dataset_id = job.get("dataset_id") or source_ref
        version = job.get("dataset_version") or ds.get("version")
        if not dataset_id and ds.get("id") is not None:
            dataset_id = str(ds["id"])
        if not version and entry.get("files") and isinstance(entry["files"][0], dict):
            version = entry["files"][0].get("version")
        if not dataset_id or not version:
            raise IntegrationError("INVALID_DATASET_REF", "Token Factory input must include Donghua source_ref and dataset version")
        if job.get("dataset_id") and str(dataset_id) != str(job["dataset_id"]):
            raise IntegrationError("DATASET_REF_MISMATCH", "platform input dataset reference does not match run params", 409)
        job["dataset_id"] = str(dataset_id)
        job["dataset_version"] = str(version)
        job["source_ref"] = job.get("source_ref") or str(source_ref or dataset_id)
        files = entry.get("files")
        if not job.get("expected_sha256") and isinstance(files, list) and files and isinstance(files[0], dict):
            job["expected_sha256"] = files[0].get("sha256")
        self._save(job)

    def _fail_factory(self, context, code, message):
        if self.failure_reporter:
            try:
                self.failure_reporter(context, code, message)
            except Exception:
                pass
            return
        path = "/tool-runs/" + urllib.parse.quote(context["run_no"], safe="") + "/fail"
        try:
            self._factory_request("POST", path, context["run_token"], _json_bytes({"code": code[:32], "message": message[:1000]}))
        except Exception:
            pass

    def _execute(self, job, context):
        started_mono = time.monotonic()
        try:
            self._update(job, "running", 5, "requesting authorized Donghua dataset")
            self._progress(context, 5, "读取东华数据")
            self._resolve_dataset(job, context)
            raw, source_hash, content_type = self.fetcher(job["dataset_id"], job["dataset_version"],
                                                          job.get("expected_sha256"), self.config.max_input_bytes)
            self._update(job, progress=30, message="validating and converting numeric matrix")
            self._progress(context, 30, "校验来源并转换张量")
            cache_key = _sha(("tensorlab-integration-1\0" + source_hash + "\0" + job["dataset_version"] +
                              "\0" + job["data_format"]).encode("utf-8"))
            cached = self._cache_get(cache_key)
            if cached:
                tensor, cache_entry = cached
                shape, elements = cache_entry["shape"], cache_entry["elements"]
                reused = True
            else:
                tensor, shape, elements = numeric_tensor(raw, job["data_format"])
                reused = False
            output_hash = _sha(tensor)
            output_dir = self.config.data_dir / job["run_no"]
            output_dir.mkdir(parents=True, exist_ok=True)
            tensor_path = output_dir / "tensor.f32"
            tensor_path.write_bytes(tensor)
            if not reused:
                self._cache_put(cache_key, job["run_no"], tensor, output_hash, shape, elements)
            manifest = {"schema": "tensorlab-output-1", "run_no": job["run_no"], "task_no": job["task_no"],
                        "operation": "numeric_matrix_to_float32_tensor", "source": {"system": "donghua",
                        "dataset_id": job["dataset_id"], "version": job["dataset_version"], "source_ref": job.get("source_ref"),
                        "sha256": source_hash, "content_type": content_type},
                        "output": {"resource_id": "TL-" + job["run_no"], "file": "tensor.f32", "sha256": output_hash,
                                   "shape": shape, "dtype": "float32-le", "elements": elements},
                        "tool": {"name": "TensorLab", "version": "integration-1", "data_format": job["data_format"],
                                 "reuse": {"hit": reused, "cache_key": cache_key}},
                        "evaluation": {"status": "structural_checks_passed", "scientific_quality": "not_evaluated",
                                       "independent_scorer": None}}
            lineage = {"schema": "tensorlab-lineage-1", "run_no": job["run_no"], "dataset_id": job["dataset_id"],
                       "dataset_version": job["dataset_version"], "source_sha256": source_hash,
                       "output_resource_id": "TL-" + job["run_no"], "output_sha256": output_hash}
            tokenization = {"status": "not_applicable", "method": None, "version": None, "input_units": None,
                            "output_units": None, "padding_units": None, "unit": None,
                            "billing_mapping": "not_assigned_by_tensorlab"}
            metering = {"schema": "tensorlab-metering-1", "profile": job.get("metering_profile"), "status": "partial",
                        "data_tokenization": tokenization,
                        "model_usage": {"status": "not_called", "llm_calls": 0, "input_tokens": None,
                                        "output_tokens": None, "reasoning_tokens": None, "source": "not_applicable"},
                        "processing": {"input_bytes": len(raw), "output_bytes": len(tensor), "tensor_elements": elements,
                                       "generated_resources": 0 if reused else 1, "reused_resources": 1 if reused else 0,
                                       "wall_ms": round((time.monotonic() - started_mono) * 1000, 3),
                                       "duration_source": "server_monotonic_clock"},
                        "billing": {"status": "pending_token_factory", "price_schedule_id": None, "currency": None, "amount": None},
                        "contribution_refs": [{"party_ref": "东华", "role": "upstream_provider", "verified": False},
                                              {"party_ref": "TensorLab", "role": "tensor_processor", "verified": False}]}
            evaluation = {"status": "structural_checks_passed", "scientific_quality": "not_evaluated",
                          "task_quality": "not_evaluated", "independent_scorer": None}
            package_path = output_dir / "tensorlab-output.zip"
            with zipfile.ZipFile(package_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                archive.writestr("manifest.json", _json_bytes(manifest))
                archive.writestr("lineage.json", _json_bytes(lineage))
                archive.writestr("metering.json", _json_bytes(metering))
                archive.writestr("evaluation.json", _json_bytes(evaluation))
                archive.write(tensor_path, "tensor.f32")
            self._update(job, progress=70, message="publishing result dataset to Token Factory")
            self._progress(context, 70, "回传张量结果与追溯清单")
            published = self.publisher(context, package_path, manifest)
            result = {"output_dataset_id": published.get("output_dataset_id") or published.get("dataset_id"),
                      "output_resource_id": manifest["output"]["resource_id"], "manifest": manifest,
                      "lineage": lineage, "metering": metering, "evaluation": evaluation,
                      "files": [{"file_name": p.name, "size_bytes": p.stat().st_size, "sha256": _sha(p.read_bytes()),
                                 "download_path": "/api/v1/tensorlab/runs/" + job["run_no"] + "/files/" + p.name}
                                for p in (package_path, tensor_path)]}
            self._update(job, "succeeded", 100, "published to Token Factory", result=result)
        except IntegrationError as exc:
            message = str(exc)[:500]
            self._update(job, "failed", 100, "processing failed", {"code": exc.code, "message": message})
            self._fail_factory(context, exc.code, message)
        except Exception as exc:
            # Do not persist exception reprs which could contain URLs or credentials.
            message = "internal processing error; inspect secured server diagnostics"
            self._update(job, "failed", 100, "processing failed", {"code": "PROCESSING_FAILED", "message": message,
                                                                        "diagnostic_type": type(exc).__name__})
            self._fail_factory(context, "PROCESSING_FAILED", message)
        finally:
            with self._lock:
                self._active.discard(job["run_no"])

    def get_result(self, run_no):
        job = self._load(run_no)
        if not job:
            raise IntegrationError("RUN_NOT_FOUND", "run was not found", 404)
        if job.get("status") != "succeeded" or not job.get("result"):
            raise IntegrationError("RESULT_NOT_READY", "result is not available", 409)
        return job["result"]

    def get_file(self, run_no, name):
        if not NAME_RE.fullmatch(name):
            raise IntegrationError("INVALID_FILE_NAME", "file name is invalid")
        result = self.get_result(run_no)
        item = next((f for f in result["files"] if f["file_name"] == name), None)
        if not item:
            raise IntegrationError("FILE_NOT_FOUND", "result file was not found", 404)
        path = (self.config.data_dir / run_no / name).resolve()
        if path.parent != (self.config.data_dir / run_no).resolve() or not path.is_file():
            raise IntegrationError("FILE_NOT_FOUND", "result file was not found", 404)
        return path, item


def make_handler(service: IntegrationService):
    class Handler(BaseHTTPRequestHandler):
        server_version = "TensorLabIntegration/1"

        def log_message(self, fmt, *args):
            # Never log request bodies, query strings, Authorization or signed URLs.
            print("[integration] " + self.address_string() + " " + fmt % args)

        def _json(self, status, body):
            raw = _json_bytes(body)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def _authorized(self, expected, supplied):
            return bool(expected and supplied and hmac.compare_digest(expected.encode(), supplied.encode()))

        def _read_json(self, limit=1024 * 1024):
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                raise IntegrationError("INVALID_CONTENT_LENGTH", "Content-Length is invalid")
            if length < 1 or length > limit:
                raise IntegrationError("REQUEST_TOO_LARGE", "JSON request body is empty or exceeds limit", 413)
            try:
                value = json.loads(self.rfile.read(length).decode("utf-8"))
            except Exception as exc:
                raise IntegrationError("INVALID_JSON", "request body is not valid UTF-8 JSON") from exc
            return value

        def do_GET(self):
            path = urllib.parse.urlparse(self.path).path
            if path == "/healthz":
                return self._json(200, {"ok": True, "service": "tensorlab-integration", "protocol": "tensorlab-integration-1"})
            if not self._authorized(service.config.result_key, self.headers.get("X-TensorLab-Result-Key", "")):
                return self._json(401, {"code": "RESULT_AUTH_REQUIRED", "message": "valid result API key required"})
            m = re.fullmatch(r"/api/v1/tensorlab/runs/([^/]+)/result", path)
            f = re.fullmatch(r"/api/v1/tensorlab/runs/([^/]+)/files/([^/]+)", path)
            try:
                if m:
                    return self._json(200, {"code": 0, "message": "ok", "data": service.get_result(urllib.parse.unquote(m.group(1)))})
                if f:
                    run_no, name = urllib.parse.unquote(f.group(1)), urllib.parse.unquote(f.group(2))
                    file_path, meta = service.get_file(run_no, name)
                    data = file_path.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip" if name.endswith(".zip") else "application/octet-stream")
                    self.send_header("Content-Disposition", "attachment; filename=\"" + name + "\"")
                    self.send_header("X-Content-SHA256", meta["sha256"])
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(data)
                    return
                return self._json(404, {"code": "NOT_FOUND", "message": "endpoint not found"})
            except IntegrationError as exc:
                return self._json(exc.http_status, {"code": exc.code, "message": str(exc)})

        def do_POST(self):
            path = urllib.parse.urlparse(self.path).path
            if path != service.config.callback_path:
                return self._json(404, {"code": "NOT_FOUND", "message": "endpoint not found"})
            supplied = self.headers.get("X-Tool-Callback-Token", "")
            if not self._authorized(service.config.callback_secret, supplied):
                return self._json(401, {"code": "CALLBACK_AUTH_REQUIRED", "message": "valid callback token required"})
            try:
                response = service.submit(self._read_json())
                return self._json(200, {"ok": True, "data": response})
            except IntegrationError as exc:
                return self._json(exc.http_status, {"ok": False, "code": exc.code, "message": str(exc)})

    return Handler


def main():
    config = Config()
    config.validate_service()
    service = IntegrationService(config)
    server = ThreadingHTTPServer((config.bind, config.port), make_handler(service))
    print("TensorLab integration adapter listening on {}:{}; platform and Donghua URLs are configured (secrets hidden)".format(config.bind, config.port), flush=True)
    print("Callback path: {} | result API: /api/v1/tensorlab/runs/{{run_no}}/result".format(config.callback_path), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        service._executor.shutdown(wait=True, cancel_futures=False)


if __name__ == "__main__":
    main()
