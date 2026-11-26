import json
import os

from trellis_silicon import cmid_worker, core
from trellis_silicon.patches import cascade


class Sampler:
    def sample_once(self):
        return "sample"


class Pipeline:
    def __init__(self):
        self.sparse_structure_sampler = Sampler()
        self.shape_slat_sampler = Sampler()
        self.tex_slat_sampler = Sampler()


def test_sampler_progress_counts_cascade_steps_and_restores_methods():
    pipeline = Pipeline()
    updates = []

    with core._track_sampling_progress(
        pipeline,
        "1024_cascade",
        2,
        lambda progress, message: updates.append((progress, message)),
    ):
        for _ in range(2):
            pipeline.sparse_structure_sampler.sample_once()
        for _ in range(4):
            pipeline.shape_slat_sampler.sample_once()
        for _ in range(2):
            pipeline.tex_slat_sampler.sample_once()

    assert len(updates) == 8
    assert updates[-1][0] == 73
    assert updates[-1][1] == "Đang tạo vật liệu và bề mặt…"
    assert "sample_once" not in pipeline.sparse_structure_sampler.__dict__
    assert pipeline.shape_slat_sampler.sample_once() == "sample"


def test_progress_reporter_writes_percentage_elapsed_time_and_eta(tmp_path, monkeypatch):
    times = iter((100.0, 120.0))
    monkeypatch.setattr(cmid_worker.time, "monotonic", lambda: next(times))
    reporter = cmid_worker.ProgressReporter(tmp_path, estimated_seconds=100)

    reporter.update("generating", "Đang dựng hình…", 50)

    payload = json.loads((tmp_path / "status.json").read_text())
    assert payload == {
        "state": "generating",
        "message": "Đang dựng hình…",
        "progress": 50.0,
        "elapsedSeconds": 20,
        "estimatedSecondsRemaining": 56,
    }


def test_studio_uses_the_mps_safe_environment(monkeypatch):
    for key in (
        "SPARSE_ATTN_BACKEND",
        "CFG_BATCH",
        "CMID_BALANCED_MAX_TOKENS",
        "CMID_STUDIO_MAX_TOKENS",
    ):
        monkeypatch.delenv(key, raising=False)

    cmid_worker.configure_generation_environment({"pipeline": "1024_cascade"})

    assert {
        key: os.environ[key]
        for key in ("SPARSE_ATTN_BACKEND", "CFG_BATCH", "CMID_STUDIO_MAX_TOKENS")
    } == {
        "SPARSE_ATTN_BACKEND": "naive",
        "CFG_BATCH": "0",
        "CMID_STUDIO_MAX_TOKENS": "10240",
    }


def test_balanced_uses_a_direct_1024_token_cap(monkeypatch):
    for key in ("SPARSE_ATTN_BACKEND", "CFG_BATCH", "CMID_BALANCED_MAX_TOKENS"):
        monkeypatch.delenv(key, raising=False)

    cmid_worker.configure_generation_environment({"pipeline": "1024"})

    assert os.environ["SPARSE_ATTN_BACKEND"] == "naive"
    assert os.environ["CFG_BATCH"] == "0"
    assert os.environ["CMID_BALANCED_MAX_TOKENS"] == "8192"


def test_sparse_coordinate_cap_is_even_and_within_the_limit():
    coords = core.torch.arange(80, dtype=core.torch.int32).reshape(20, 4)

    capped = core._cap_sparse_coords(coords, 8, "Balanced")

    assert capped.shape == (7, 4)
    assert capped.is_contiguous()
    assert capped.tolist() == coords[::3].tolist()


def test_cascade_patch_enforces_the_token_cap(tmp_path, monkeypatch):
    source = tmp_path / "trellis2" / "pipelines" / "trellis2_image_to_3d.py"
    source.parent.mkdir(parents=True)
    source.write_text(
        "            if num_tokens < max_num_tokens or hr_resolution == 1024:\n"
        "                if hr_resolution != resolution:\n"
        "                    print(f\"Due to the limited number of tokens, the resolution is reduced to {hr_resolution}.\")\n"
        "                break\n"
        "            hr_resolution -= 128\n"
    )
    monkeypatch.setattr(cascade, "TRELLIS_ROOT", str(tmp_path))

    cascade.patch_cascade_token_cap()
    patched = source.read_text()

    assert cascade.MARKER in patched
    assert "num_tokens <= max_num_tokens" in patched
    assert "coords = coords[::stride][:max_num_tokens].contiguous()" in patched
