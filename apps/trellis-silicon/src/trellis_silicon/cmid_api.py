"""Local CMID bridge: upload views, run TRELLIS, preview and persist GLB assets.

Run with .venv/bin/python -m trellis_silicon.cmid_api (loopback only).
"""

import base64
import io
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote, unquote, urljoin, urlsplit

import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[2]
MAX_IMAGE_BYTES = 6 * 1024 * 1024
MAX_MODEL_BYTES = 50 * 1024 * 1024
TUS_CHUNK_BYTES = 6 * 1024 * 1024
TUS_VERSION = "1.0.0"
VIEWS = ("front", "left", "right", "back")
RUNNING = {"loading", "generating"}
QUALITY_PRESETS = {
    "fast": {
        "pipeline": "512",
        "textureSize": 1024,
        "steps": 8,
        "maxFaces": 200_000,
        "estimatedSeconds": 140,
    },
    "balanced": {
        "pipeline": "1024",
        "textureSize": 2048,
        "steps": 12,
        "maxFaces": 400_000,
        "estimatedSeconds": 17 * 60,
    },
    "studio": {
        "pipeline": "1024_cascade",
        "textureSize": 2048,
        "steps": 12,
        "maxFaces": 600_000,
        "estimatedSeconds": 19 * 60,
    },
}


def allowed_origins():
    local = {
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }
    configured = {
        value.strip().rstrip("/")
        for value in os.environ.get("CMID_ALLOWED_ORIGINS", "").split(",")
        if value.strip()
    }
    return local | configured


def valid_glb(path):
    if not path.is_file() or path.stat().st_size < 20:
        return False
    with path.open("rb") as stream:
        magic, version, length = struct.unpack("<4sII", stream.read(12))
    return magic == b"glTF" and version == 2 and length == path.stat().st_size


class StorageConfigurationError(RuntimeError):
    """The local bridge cannot find a usable server-side Storage config."""


class StorageUploadError(RuntimeError):
    """Supabase Storage rejected or could not complete an upload."""


@lru_cache(maxsize=1)
def backend_environment():
    """Read only the sibling backend's server env; never send it to the browser."""
    configured = os.environ.get("CMID_SUPABASE_ENV_FILE", "").strip()
    env_file = Path(configured).expanduser() if configured else ROOT.parent / "backend" / ".env"
    values = {}
    try:
        lines = env_file.read_text().splitlines()
    except OSError:
        return values
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].lstrip()
        key, separator, value = line.partition("=")
        if not separator or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key.strip()):
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key.strip()] = value
    return values


def storage_setting(name):
    return os.environ.get(name, "").strip() or backend_environment().get(name, "").strip()


def supabase_base_url():
    configured = storage_setting("SUPABASE_URL")
    if configured:
        parsed = urlsplit(configured)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise StorageConfigurationError("SUPABASE_URL không hợp lệ.")
        return configured.rstrip("/")

    connection = storage_setting("DIRECT_URL") or storage_setting("DATABASE_URL")
    if not connection:
        raise StorageConfigurationError(
            "Thiếu SUPABASE_URL (hoặc DATABASE_URL) để tải mô hình lên Supabase."
        )
    try:
        parsed = urlsplit(connection)
        username = unquote(parsed.username or "")
    except ValueError as error:
        raise StorageConfigurationError("DATABASE_URL của Supabase không hợp lệ.") from error
    reference_match = re.fullmatch(r"postgres\.([a-z0-9]+)", username, re.IGNORECASE)
    host_match = re.fullmatch(
        r"db\.([a-z0-9]+)\.supabase\.co", parsed.hostname or "", re.IGNORECASE
    )
    project_reference = (
        reference_match.group(1) if reference_match else host_match.group(1) if host_match else None
    )
    if not project_reference:
        raise StorageConfigurationError(
            "Không xác định được Supabase project từ DATABASE_URL. Hãy cấu hình SUPABASE_URL."
        )
    return f"https://{project_reference}.supabase.co"


def model_bucket():
    bucket = storage_setting("SUPABASE_PRODUCT_MODEL_BUCKET") or "product-models"
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket):
        raise StorageConfigurationError("SUPABASE_PRODUCT_MODEL_BUCKET không hợp lệ.")
    return bucket


def storage_object_path(owner_key, job_id):
    product = re.fullmatch(r"product-(\d+)", owner_key or "")
    draft = re.fullmatch(
        r"draft-([a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})",
        owner_key or "",
        re.IGNORECASE,
    )
    if product:
        return f"products/{product.group(1)}/{job_id}.glb"
    if draft:
        return f"drafts/{draft.group(1).lower()}/{job_id}.glb"
    return f"jobs/{job_id}.glb"


class SupabaseModelStorage:
    def __init__(self):
        self.bucket_checked = False
        self.lock = threading.Lock()

    @staticmethod
    def _assert_response(response, action):
        if response.is_success:
            return
        detail = response.text[:300].strip()
        suffix = f": {detail}" if detail else ""
        raise StorageUploadError(f"{action} thất bại ({response.status_code}){suffix}")

    @staticmethod
    def _headers(secret):
        return {"apikey": secret, "Authorization": f"Bearer {secret}"}

    def _ensure_bucket(self, client, base_url, secret, bucket):
        with self.lock:
            if self.bucket_checked:
                return
            response = client.get(
                f"{base_url}/storage/v1/bucket/{quote(bucket, safe='')}",
                headers=self._headers(secret),
            )
            if response.status_code == 404:
                response = client.post(
                    f"{base_url}/storage/v1/bucket",
                    headers={**self._headers(secret), "Content-Type": "application/json"},
                    json={
                        "id": bucket,
                        "name": bucket,
                        "public": True,
                        "file_size_limit": MAX_MODEL_BYTES,
                        "allowed_mime_types": [
                            "model/gltf-binary",
                            "application/octet-stream",
                        ],
                    },
                )
                self._assert_response(response, f"Tạo bucket {bucket}")
            else:
                self._assert_response(response, f"Kiểm tra bucket {bucket}")
                if not response.json().get("public"):
                    raise StorageConfigurationError(
                        f"Bucket {bucket} đang ở chế độ private; trình xem 3D cần bucket public."
                    )
            self.bucket_checked = True

    @staticmethod
    def _upload_endpoint(base_url):
        parsed = urlsplit(base_url)
        match = re.fullmatch(r"([a-z0-9-]+)\.supabase\.co", parsed.hostname or "", re.I)
        if match:
            return f"https://{match.group(1)}.storage.supabase.co/storage/v1/upload/resumable"
        return f"{base_url}/storage/v1/upload/resumable"

    @staticmethod
    def _metadata(value):
        return base64.b64encode(value.encode()).decode()

    def upload(self, job_id, source, owner_key):
        size = source.stat().st_size
        if size > MAX_MODEL_BYTES:
            raise StorageUploadError("Mô hình vượt quá giới hạn 50 MB của Supabase Storage.")

        base_url = supabase_base_url()
        secret = storage_setting("SUPABASE_SECRET_KEY")
        if not secret:
            raise StorageConfigurationError(
                "Thiếu SUPABASE_SECRET_KEY trong backend/.env; không thể tải mô hình lên Supabase."
            )
        bucket = model_bucket()
        object_path = storage_object_path(owner_key, job_id)
        headers = self._headers(secret)
        timeout = httpx.Timeout(connect=30, read=120, write=120, pool=30)

        try:
            with httpx.Client(timeout=timeout, follow_redirects=True) as client:
                self._ensure_bucket(client, base_url, secret, bucket)
                endpoint = self._upload_endpoint(base_url)
                creation = client.post(
                    endpoint,
                    headers={
                        **headers,
                        "Tus-Resumable": TUS_VERSION,
                        "Upload-Length": str(size),
                        "Upload-Metadata": ",".join(
                            (
                                f"bucketName {self._metadata(bucket)}",
                                f"objectName {self._metadata(object_path)}",
                                f"contentType {self._metadata('model/gltf-binary')}",
                                f"cacheControl {self._metadata('31536000')}",
                            )
                        ),
                        "x-upsert": "true",
                    },
                )
                self._assert_response(creation, "Khởi tạo upload mô hình")
                location = creation.headers.get("location")
                if not location:
                    raise StorageUploadError("Supabase không trả về địa chỉ upload mô hình.")
                upload_url = urljoin(endpoint, location)

                head = client.head(
                    upload_url,
                    headers={**headers, "Tus-Resumable": TUS_VERSION},
                )
                self._assert_response(head, "Kiểm tra upload mô hình")
                offset = int(head.headers.get("upload-offset", "0"))
                with source.open("rb") as stream:
                    stream.seek(offset)
                    while offset < size:
                        chunk = stream.read(min(TUS_CHUNK_BYTES, size - offset))
                        if not chunk:
                            raise StorageUploadError("Không đọc đủ dữ liệu GLB để upload.")
                        last_error = None
                        for delay in (0, 1, 3, 7):
                            if delay:
                                time.sleep(delay)
                            try:
                                response = client.patch(
                                    upload_url,
                                    headers={
                                        **headers,
                                        "Tus-Resumable": TUS_VERSION,
                                        "Upload-Offset": str(offset),
                                        "Content-Type": "application/offset+octet-stream",
                                    },
                                    content=chunk,
                                )
                                self._assert_response(response, "Upload mô hình")
                                next_offset = int(response.headers.get("upload-offset", "-1"))
                                if next_offset != offset + len(chunk):
                                    raise StorageUploadError(
                                        "Supabase trả về vị trí upload không hợp lệ."
                                    )
                                offset = next_offset
                                break
                            except (httpx.HTTPError, StorageUploadError, ValueError) as error:
                                last_error = error
                                try:
                                    check = client.head(
                                        upload_url,
                                        headers={**headers, "Tus-Resumable": TUS_VERSION},
                                    )
                                    self._assert_response(check, "Kiểm tra lại upload mô hình")
                                    remote_offset = int(
                                        check.headers.get("upload-offset", "-1")
                                    )
                                except (httpx.HTTPError, StorageUploadError, ValueError):
                                    continue
                                if remote_offset == offset + len(chunk):
                                    offset = remote_offset
                                    break
                                if remote_offset != offset:
                                    raise StorageUploadError(
                                        "Supabase trả về vị trí upload không đồng nhất."
                                    ) from error
                        else:
                            raise StorageUploadError(
                                "Không thể upload mô hình lên Supabase sau nhiều lần thử."
                            ) from last_error
        except StorageConfigurationError:
            raise
        except StorageUploadError:
            raise
        except (httpx.HTTPError, OSError, ValueError) as error:
            raise StorageUploadError(
                "Không kết nối hoặc không upload được mô hình lên Supabase."
            ) from error

        encoded_path = "/".join(quote(part, safe="") for part in object_path.split("/"))
        return {
            "modelUrl": f"{base_url}/storage/v1/object/public/{quote(bucket, safe='')}/{encoded_path}",
            "fileName": f"trellis-{job_id[:8]}.glb",
            "fileSize": size,
        }


class JobStore:
    def __init__(self, root, assets, launch=None, storage=None):
        self.root = Path(root)
        self.assets = Path(assets)
        self.root.mkdir(parents=True, exist_ok=True)
        self.processes = {}
        self.lock = threading.RLock()
        self.launch = launch or self._launch
        self.storage = storage or SupabaseModelStorage()

    def directory(self, job_id):
        if not re.fullmatch(r"[a-f0-9]{32}", job_id):
            raise HTTPException(404, "Không tìm thấy lượt tạo mô hình.")
        directory = self.root / job_id
        if not (directory / "status.json").is_file():
            raise HTTPException(404, "Không tìm thấy lượt tạo mô hình.")
        return directory

    @staticmethod
    def write(directory, payload):
        temporary = directory / "api-status.tmp"
        temporary.write_text(json.dumps(payload))
        temporary.replace(directory / "status.json")

    def _launch(self, directory):
        with (directory / "generation.log").open("wb") as output:
            return subprocess.Popen(
                [sys.executable, "-u", "-m", "trellis_silicon.cmid_worker", str(directory)],
                cwd=ROOT, stdout=output, stderr=subprocess.STDOUT,
            )

    def get(self, job_id):
        with self.lock:
            directory = self.directory(job_id)
            status = json.loads((directory / "status.json").read_text())
            process = self.processes.get(job_id)
            if status["state"] in RUNNING and (process is None or process.poll() is not None):
                # Re-read after poll: the worker may have finished between the two reads.
                status = json.loads((directory / "status.json").read_text())
                if status["state"] in RUNNING:
                    status = {"state": "failed", "message": "TRELLIS đã dừng trước khi hoàn tất. Hãy thử tạo lại mô hình."}
                    self.write(directory, status)
            if status["state"] == "completed" and not valid_glb(directory / "model.glb"):
                status = {"state": "failed", "message": "TRELLIS chưa xuất được tệp GLB hợp lệ. Hãy thử tạo lại."}
                self.write(directory, status)
            saved_metadata = self.saved_metadata(directory)
            legacy_saved = (self.assets / f"{job_id}.glb").is_file()
            return {
                **status, "id": job_id,
                "previewUrl": f"/jobs/{job_id}/model" if status["state"] == "completed" else None,
                "savedUrl": (
                    saved_metadata["modelUrl"]
                    if saved_metadata
                    else f"/models/generated/{job_id}.glb" if legacy_saved else None
                ),
            }

    @staticmethod
    def saved_metadata(directory):
        try:
            payload = json.loads((directory / "saved-model.json").read_text())
        except (OSError, json.JSONDecodeError):
            return None
        if (
            isinstance(payload, dict)
            and isinstance(payload.get("modelUrl"), str)
            and isinstance(payload.get("fileName"), str)
            and isinstance(payload.get("fileSize"), int)
        ):
            return payload
        return None

    def start(self, images, settings):
        with self.lock:
            for job_id, process in self.processes.items():
                if process.poll() is None:
                    raise HTTPException(409, "TRELLIS đang tạo một mô hình khác. Vui lòng đợi hoàn tất.")
            job_id = uuid.uuid4().hex
            directory = self.root / job_id
            directory.mkdir()
            names = []
            for view, image in images:
                name = f"{view}.png"
                image.save(directory / name)
                names.append(name)
            (directory / "input.json").write_text(json.dumps({**settings, "images": names}))
            self.write(directory, {
                "state": "loading",
                "message": "Đang khởi động TRELLIS…",
                "progress": 0,
                "elapsedSeconds": 0,
                "estimatedSecondsRemaining": settings["estimatedSeconds"],
            })
            try:
                self.processes[job_id] = self.launch(directory)
            except OSError as error:
                self.write(directory, {"state": "failed", "message": "Không khởi động được TRELLIS."})
                raise HTTPException(503, "Không khởi động được TRELLIS.") from error
            return self.get(job_id)

    def cancel(self, job_id):
        with self.lock:
            self.directory(job_id)
            process = self.processes.get(job_id)
            if process is not None and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
                self.write(self.directory(job_id), {"state": "cancelled", "message": "Đã dừng tạo mô hình."})
            return self.get(job_id)

    def save(self, job_id):
        with self.lock:
            job = self.get(job_id)
            directory = self.directory(job_id)
            saved = self.saved_metadata(directory)
            if saved:
                return saved
            if job["state"] != "completed":
                raise HTTPException(409, "Mô hình chưa sẵn sàng để lưu.")
            try:
                settings = json.loads((directory / "input.json").read_text())
            except (OSError, json.JSONDecodeError):
                settings = {}
            saved = self.storage.upload(job_id, directory / "model.glb", settings.get("ownerKey"))
            temporary = directory / "saved-model.tmp"
            temporary.write_text(json.dumps(saved))
            temporary.replace(directory / "saved-model.json")
            return saved


def create_app(store=None):
    store = store or JobStore(
        ROOT / "outputs" / "cmid-jobs",
        os.environ.get("CMID_MODEL_ASSETS_DIR", ROOT.parent / "frontend" / "public" / "models" / "generated"),
    )
    @asynccontextmanager
    async def lifespan(_app):
        yield
        for job_id in list(store.processes):
            store.cancel(job_id)

    app = FastAPI(title="CMID TRELLIS", docs_url=None, redoc_url=None, lifespan=lifespan)
    origins = allowed_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=sorted(origins),
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type"],
    )
    app.state.jobs = store

    @app.middleware("http")
    async def local_origin_only(request, call_next):
        origin = request.headers.get("origin")
        if origin and origin.rstrip("/") not in origins:
            return JSONResponse({"detail": "Origin không được phép."}, status_code=403)
        return await call_next(request)

    @app.get("/health")
    def health():
        return {"service": "cmid-trellis", "ready": (ROOT / "TRELLIS.2").is_dir()}

    @app.post("/jobs", status_code=202)
    async def start_job(
        front: Annotated[UploadFile, File()],
        left: Annotated[UploadFile | None, File()] = None,
        right: Annotated[UploadFile | None, File()] = None,
        back: Annotated[UploadFile | None, File()] = None,
        preset: Annotated[Literal["fast", "balanced", "studio"], Form()] = "balanced",
        seed: Annotated[int, Form(ge=0, le=2147483647)] = 42,
        ownerKey: Annotated[str, Form(max_length=100)] = "",
    ):
        images = []
        for view, upload in zip(VIEWS, (front, left, right, back)):
            if upload is None:
                continue
            try:
                data = await upload.read(MAX_IMAGE_BYTES + 1)
                if len(data) > MAX_IMAGE_BYTES:
                    raise HTTPException(413, "Mỗi ảnh không được vượt quá 6 MB.")
                with Image.open(io.BytesIO(data)) as image:
                    if image.width * image.height > 24_000_000:
                        raise HTTPException(413, "Ảnh không được vượt quá 24 triệu điểm ảnh.")
                    normalized = ImageOps.exif_transpose(image).convert("RGBA")
                    normalized.thumbnail((2048, 2048))
                    images.append((view, normalized.copy()))
            except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
                raise HTTPException(422, "Tệp ảnh không hợp lệ. Hãy chọn JPG, PNG, WEBP hoặc AVIF.") from error
            finally:
                await upload.close()
        return store.start(
            images,
            {
                "preset": preset,
                **QUALITY_PRESETS[preset],
                "seed": seed,
                "ownerKey": ownerKey,
            },
        )

    @app.get("/jobs/{job_id}")
    def get_job(job_id: str):
        return store.get(job_id)

    @app.delete("/jobs/{job_id}")
    def cancel_job(job_id: str):
        return store.cancel(job_id)

    @app.get("/jobs/{job_id}/model")
    def preview_model(job_id: str):
        if store.get(job_id)["state"] != "completed":
            raise HTTPException(409, "Mô hình chưa sẵn sàng để xem.")
        return FileResponse(store.directory(job_id) / "model.glb", media_type="model/gltf-binary")

    @app.get("/models/generated/{job_id}.glb")
    def saved_model(job_id: str):
        if not re.fullmatch(r"[a-f0-9]{32}", job_id):
            raise HTTPException(404, "Không tìm thấy mô hình 3D.")
        model = store.assets / f"{job_id}.glb"
        if not valid_glb(model):
            raise HTTPException(404, "Không tìm thấy mô hình 3D.")
        return FileResponse(model, media_type="model/gltf-binary")

    @app.post("/jobs/{job_id}/save")
    def save_model(job_id: str):
        try:
            return store.save(job_id)
        except StorageConfigurationError as error:
            raise HTTPException(503, str(error)) from error
        except StorageUploadError as error:
            raise HTTPException(502, str(error)) from error

    return app


def main():
    import uvicorn

    uvicorn.run(create_app(), host="127.0.0.1", port=7861)


if __name__ == "__main__":
    main()
