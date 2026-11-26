import io
import json
import struct

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from trellis_silicon.cmid_api import JobStore, create_app


class Process:
    def __init__(self):
        self.returncode = None

    def poll(self):
        return self.returncode

    def terminate(self):
        self.returncode = -15

    def wait(self, timeout=None):
        return self.returncode


class Storage:
    def __init__(self):
        self.uploads = []

    def upload(self, job_id, source, owner_key):
        self.uploads.append(
            {
                "jobId": job_id,
                "ownerKey": owner_key,
                "content": source.read_bytes(),
            }
        )
        return {
            "modelUrl": (
                "https://project.supabase.co/storage/v1/object/public/"
                f"product-models/products/122/{job_id}.glb"
            ),
            "fileName": f"trellis-{job_id[:8]}.glb",
            "fileSize": source.stat().st_size,
        }


def image_bytes(color="red"):
    output = io.BytesIO()
    Image.new("RGB", (16, 16), color).save(output, format="PNG")
    return output.getvalue()


def complete(store, job_id, *, valid=True):
    directory = store.directory(job_id)
    # Minimal GLB container for persistence/transport tests; no inference is mocked as real.
    body = b'{"asset":{"version":"2.0"}} '
    body += b" " * (-len(body) % 4)
    glb = struct.pack("<4sII", b"glTF", 2, 20 + len(body)) + struct.pack("<I4s", len(body), b"JSON") + body
    (directory / "model.glb").write_bytes(glb if valid else b"broken")
    store.write(directory, {"state": "completed", "message": "Done"})
    store.processes[job_id].returncode = 0
    return glb


@pytest.fixture
def api(tmp_path):
    store = JobStore(
        tmp_path / "jobs",
        tmp_path / "assets",
        launch=lambda _: Process(),
        storage=Storage(),
    )
    with TestClient(create_app(store)) as client:
        yield client, store


def start(client, owner_key="product-122", **extra):
    return client.post(
        "/jobs",
        files={"front": ("front.png", image_bytes(), "image/png"), **extra},
        data={"ownerKey": owner_key},
    )


def test_multiview_order_keeps_missing_side_and_settings(api):
    client, store = api
    response = start(client, right=("right.png", image_bytes("blue"), "image/png"), back=("back.png", image_bytes("green"), "image/png"))
    assert response.status_code == 202
    payload = json.loads((store.directory(response.json()["id"]) / "input.json").read_text())
    assert payload["images"] == ["front.png", "right.png", "back.png"]
    assert payload["preset"] == "balanced"
    assert payload["pipeline"] == "1024"
    assert payload["textureSize"] == 2048
    assert payload["steps"] == 12
    assert payload["maxFaces"] == 400_000
    assert payload["ownerKey"] == "product-122"
    assert response.json()["progress"] == 0
    assert response.json()["estimatedSecondsRemaining"] == 17 * 60


@pytest.mark.parametrize(
    ("preset", "pipeline", "texture_size", "steps", "max_faces"),
    [
        ("fast", "512", 1024, 8, 200_000),
        ("balanced", "1024", 2048, 12, 400_000),
        ("studio", "1024_cascade", 2048, 12, 600_000),
    ],
)
def test_quality_presets_are_applied_as_one_validated_configuration(
    api, preset, pipeline, texture_size, steps, max_faces
):
    client, store = api
    response = client.post(
        "/jobs",
        files={"front": ("front.png", image_bytes(), "image/png")},
        data={"preset": preset},
    )
    assert response.status_code == 202
    payload = json.loads(
        (store.directory(response.json()["id"]) / "input.json").read_text()
    )
    assert {
        key: payload[key]
        for key in ("preset", "pipeline", "textureSize", "steps", "maxFaces")
    } == {
        "preset": preset,
        "pipeline": pipeline,
        "textureSize": texture_size,
        "steps": steps,
        "maxFaces": max_faces,
    }


def test_generate_preview_save_and_restart(api):
    client, store = api
    job_id = start(client).json()["id"]
    assert client.get(f"/jobs/{job_id}/model").status_code == 409
    assert client.post(f"/jobs/{job_id}/save").status_code == 409
    glb = complete(store, job_id)
    job = client.get(f"/jobs/{job_id}").json()
    preview = client.get(job["previewUrl"])
    assert preview.status_code == 200
    assert preview.content == glb
    assert preview.headers["content-type"] == "model/gltf-binary"
    saved = client.post(f"/jobs/{job_id}/save").json()
    assert saved["modelUrl"] == (
        "https://project.supabase.co/storage/v1/object/public/"
        f"product-models/products/122/{job_id}.glb"
    )
    assert not (store.assets / f"{job_id}.glb").exists()
    assert store.storage.uploads == [
        {"jobId": job_id, "ownerKey": "product-122", "content": glb}
    ]
    assert json.loads(
        (store.directory(job_id) / "saved-model.json").read_text()
    ) == saved
    restarted = JobStore(store.root, store.assets, storage=store.storage)
    assert restarted.get(job_id)["savedUrl"] == saved["modelUrl"]
    assert client.post(f"/jobs/{job_id}/save").json() == saved
    assert len(store.storage.uploads) == 1


def test_only_one_generation_and_cancel_releases_slot(api):
    client, store = api
    job_id = start(client).json()["id"]
    assert start(client).status_code == 409
    assert client.delete(f"/jobs/{job_id}").json()["state"] == "cancelled"
    assert store.processes[job_id].returncode == -15
    assert start(client).status_code == 202


def test_crash_and_missing_output_are_not_reported_as_success(api):
    client, store = api
    job_id = start(client).json()["id"]
    store.processes[job_id].returncode = 1
    assert client.get(f"/jobs/{job_id}").json()["state"] == "failed"
    next_id = start(client).json()["id"]
    complete(store, next_id, valid=False)
    assert client.post(f"/jobs/{next_id}/save").status_code == 409


def test_validation_and_origin(api):
    client, _ = api
    assert client.post("/jobs").status_code == 422
    assert client.post("/jobs", files={"front": ("a.png", b"not an image", "image/png")}).status_code == 422
    assert client.post("/jobs", files={"front": ("a.png", b"x" * (6 * 1024 * 1024 + 1), "image/png")}).status_code == 413
    assert client.post("/jobs", files={"front": ("a.png", image_bytes(), "image/png")}, data={"preset": "invalid"}).status_code == 422
    assert client.post("/jobs", headers={"Origin": "https://untrusted.example"}).status_code == 403
    assert client.get("/jobs/not-a-job").status_code == 404


def test_restart_marks_unfinished_job_failed(api):
    client, store = api
    job_id = start(client).json()["id"]
    restarted = JobStore(store.root, store.assets)
    assert restarted.get(job_id)["state"] == "failed"
