"""One isolated CMID generation; exiting releases all model/GPU memory."""

import json
import os
import sys
import time
from pathlib import Path


def write_status(directory, state, message, **extra):
    target = directory / "status.json"
    temporary = directory / "status.tmp"
    temporary.write_text(json.dumps({"state": state, "message": message, **extra}))
    temporary.replace(target)


class ProgressReporter:
    def __init__(self, directory, estimated_seconds):
        self.directory = directory
        self.estimated_seconds = max(1, int(estimated_seconds))
        self.started_at = time.monotonic()

    def update(self, state, message, progress, **extra):
        progress = max(0, min(100, round(float(progress), 1)))
        elapsed = max(0, round(time.monotonic() - self.started_at))

        if progress >= 100 or state not in {"loading", "generating"}:
            remaining = 0
        else:
            nominal_total = self.estimated_seconds
            if progress >= 10 and elapsed >= 10:
                observed_total = elapsed / (progress / 100)
                estimated_total = nominal_total * 0.6 + observed_total * 0.4
            else:
                estimated_total = nominal_total
            remaining = max(1, round(estimated_total - elapsed))

        write_status(
            self.directory,
            state,
            message,
            progress=progress,
            elapsedSeconds=elapsed,
            estimatedSecondsRemaining=remaining,
            **extra,
        )


def configure_generation_environment(settings):
    """Use the conservative MPS path for high-resolution CMID presets.

    PyTorch's naive sparse-attention path can crash the Metal driver on the
    1024 cascade for dense, four-view inputs.  These switches are read before
    TRELLIS imports torch, so they must be selected here rather than after the
    pipeline has been loaded.
    """
    pipeline = settings.get("pipeline")
    if pipeline not in {"1024", "1024_cascade"}:
        return

    # Keep the faster naive attention, but run CFG sequentially so it never
    # creates the batch-2 MPS matmul named in the crash reports.
    os.environ.setdefault("SPARSE_ATTN_BACKEND", "naive")
    os.environ.setdefault("CFG_BATCH", "0")
    if pipeline == "1024":
        # The direct 1024 flow has no upstream token guard. Cap its sparse
        # structure before the SLat attention materializes a >14 GiB buffer.
        os.environ.setdefault("CMID_BALANCED_MAX_TOKENS", "8192")
    else:
        # Complex product photographs can produce too many high-resolution
        # sparse tokens. The cascade patch reduces resolution in 128px steps,
        # then caps the last-resort token set deterministically when needed.
        os.environ.setdefault("CMID_STUDIO_MAX_TOKENS", "10240")


def main():
    directory = Path(sys.argv[1]).resolve()
    settings = json.loads((directory / "input.json").read_text())
    reporter = ProgressReporter(directory, settings.get("estimatedSeconds", 180))
    try:
        configure_generation_environment(settings)
        reporter.update("loading", "Đang nạp mô hình TRELLIS vào bộ nhớ…", 3)
        from PIL import Image

        # core configures Metal before importing torch.
        from .core import generate_glb, generate_multi_glb, load_pipeline

        pipeline = load_pipeline(settings["pipeline"])
        images = [Image.open(directory / name).copy() for name in settings["images"]]
        reporter.update("generating", f"Đã nạp TRELLIS. Đang phân tích {len(images)} ảnh…", 12)

        def report_generation(progress, message):
            reporter.update("generating", message, 12 + progress * 0.86)

        options = dict(
            seed=settings["seed"], pipeline_type=settings["pipeline"],
            texture_size=settings["textureSize"], steps=settings["steps"],
            max_faces=settings["maxFaces"], progress_callback=report_generation,
            output_base=str(directory / "model"),
        )
        if len(images) == 1:
            result = generate_glb(pipeline, images[0], **options)
        else:
            result = generate_multi_glb(pipeline, images, fusion_mode="stochastic", **options)
        reporter.update(
            "completed", "Mô hình đã sẵn sàng. Xoay để kiểm tra trước khi lưu.", 100,
            vertices=int(result["vertices"]), triangles=int(result["triangles"]),
        )
    except Exception as error:
        import traceback

        traceback.print_exc()
        reporter.update("failed", f"Không thể tạo mô hình: {error}", 0)
        sys.exit(1)


if __name__ == "__main__":
    main()
