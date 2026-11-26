"""
Gradio UI for TRELLIS.2 on Apple Silicon.

Run:
    trellis-silicon-web

Modes:
- Single Image
- Multi-view: Front / Back / Left / Right
"""

import gc
import os
import time
import uuid

# Keep core import before gradio; core performs MPS/backend setup.
from . import core
from .core import (
    WatchdogEmptyMeshError,
    generate_glb,
    generate_multi_glb,
    load_pipeline,
)

import gradio as gr


OUTPUT_DIR = "gradio_outputs"
os.makedirs(OUTPUT_DIR, exist_ok=True)

_PIPELINE = None
_PIPELINE_TYPE = None


def _free_pipeline():
    global _PIPELINE, _PIPELINE_TYPE

    _PIPELINE = None
    _PIPELINE_TYPE = None
    gc.collect()

    try:
        core.torch.mps.empty_cache()
    except Exception:
        pass


def _ensure_pipeline(pipeline_type):
    global _PIPELINE, _PIPELINE_TYPE

    if _PIPELINE is None or _PIPELINE_TYPE != pipeline_type:
        if _PIPELINE is not None:
            _free_pipeline()

        t0 = time.time()
        _PIPELINE = load_pipeline(pipeline_type)
        _PIPELINE_TYPE = pipeline_type
        return time.time() - t0

    return 0.0


def _format_status(result, load_time):
    lines = [
        f"Done — {result['vertices']:,} vertices, "
        f"{result['triangles']:,} triangles."
    ]

    if load_time:
        lines.append(f"Pipeline load: {load_time:.0f}s")

    lines.append(f"Generation: {result['gen_time']:.1f}s")

    if result.get("bake_time") is not None:
        lines.append(
            f"Texture bake ({result['backend']}): "
            f"{result['bake_time']:.0f}s"
        )

    lines.append(f"Output: {result['glb_path']}")

    return "\n".join(lines)


def generate_single(
    image,
    seed,
    pipeline_type,
    texture_size,
    steps,
):
    global _PIPELINE

    if image is None:
        raise gr.Error("Please upload an image first.")

    yield gr.update(value=None), (
        f"Loading {pipeline_type} pipeline..."
    )

    load_time = _ensure_pipeline(pipeline_type)

    yield gr.update(value=None), (
        "Generating single-image 3D..."
    )

    stamp = time.strftime("%Y%m%d_%H%M%S")
    output_base = os.path.join(
        OUTPUT_DIR,
        f"trellis_single_{stamp}_{uuid.uuid4().hex[:8]}",
    )

    try:
        result = generate_glb(
            _PIPELINE,
            image,
            seed=int(seed),
            pipeline_type=pipeline_type,
            texture_size=int(texture_size),
            no_texture=False,
            output_base=output_base,
            steps=int(steps),
        )

    except WatchdogEmptyMeshError as e:
        yield gr.update(value=None), str(e)
        return

    yield (
        result["glb_path"],
        _format_status(result, load_time),
    )


def generate_multi(
    front,
    back,
    left,
    right,
    seed,
    pipeline_type,
    texture_size,
    fusion_mode,
    steps,
):
    global _PIPELINE

    views = [
        image
        for image in (front, back, left, right)
        if image is not None
    ]

    if len(views) < 2:
        raise gr.Error(
            "Upload at least 2 views. "
            "For best consistency, use all 4 views."
        )

    yield gr.update(value=None), (
        f"Loading {pipeline_type} pipeline..."
    )

    load_time = _ensure_pipeline(pipeline_type)

    yield gr.update(value=None), (
        f"Generating from {len(views)} views "
        f"with {fusion_mode} fusion..."
    )

    stamp = time.strftime("%Y%m%d_%H%M%S")
    output_base = os.path.join(
        OUTPUT_DIR,
        f"trellis_multi_{stamp}_{uuid.uuid4().hex[:8]}",
    )

    try:
        result = generate_multi_glb(
            _PIPELINE,
            views,
            seed=int(seed),
            pipeline_type=pipeline_type,
            texture_size=int(texture_size),
            fusion_mode=fusion_mode,
            no_texture=False,
            output_base=output_base,
            steps=int(steps),
        )

    except WatchdogEmptyMeshError as e:
        yield gr.update(value=None), str(e)
        return

    except Exception as e:
        raise gr.Error(f"Multi-view generation failed: {e}") from e

    yield (
        result["glb_path"],
        _format_status(result, load_time),
    )


def build_demo():
    with gr.Blocks(
        title="TRELLIS.2 — Image to 3D (Apple Silicon)"
    ) as demo:

        gr.Markdown(
            "# TRELLIS.2 — Product Image to 3D\n"
            "Use **Single Image** for one photo or **Multi-view** "
            "for Front / Back / Left / Right photos of the same product.\n\n"
            "**M4 Pro 24GB recommendation:** Pipeline `512`, Texture `1024`, "
            "Steps `12`, Fusion `stochastic`."
        )

        with gr.Tabs():

            with gr.Tab("Single Image"):
                with gr.Row():

                    with gr.Column(scale=1):
                        single_image = gr.Image(
                            type="pil",
                            label="Input image",
                        )

                        single_seed = gr.Number(
                            value=42,
                            precision=0,
                            label="Seed",
                        )

                        single_pipeline = gr.Radio(
                            choices=[
                                "512",
                                "1024",
                                "1024_cascade",
                            ],
                            value="512",
                            label="Pipeline type",
                        )

                        single_texture = gr.Radio(
                            choices=[
                                "512",
                                "1024",
                                "2048",
                            ],
                            value="1024",
                            label="Texture size",
                        )

                        single_steps = gr.Slider(
                            minimum=4,
                            maximum=30,
                            value=12,
                            step=1,
                            label="Sampling steps",
                        )

                        single_button = gr.Button(
                            "Generate",
                            variant="primary",
                        )

                    with gr.Column(scale=1):
                        single_model = gr.Model3D(
                            label="Output GLB",
                            clear_color=[
                                0.1,
                                0.1,
                                0.1,
                                1.0,
                            ],
                        )

                        single_status = gr.Textbox(
                            label="Status",
                            value=(
                                "Ready. Upload an image "
                                "and click Generate."
                            ),
                            lines=8,
                            interactive=False,
                        )

                single_button.click(
                    fn=generate_single,
                    inputs=[
                        single_image,
                        single_seed,
                        single_pipeline,
                        single_texture,
                        single_steps,
                    ],
                    outputs=[
                        single_model,
                        single_status,
                    ],
                )

            with gr.Tab("Multi-view (4 images)"):

                gr.Markdown(
                    "Upload photos of the **same physical product**, "
                    "with similar lighting/background and consistent scale. "
                    "The labels help you organize the views; they are not "
                    "explicit camera-pose/extrinsic inputs to TRELLIS."
                )

                with gr.Row():

                    with gr.Column(scale=1):

                        with gr.Row():
                            front_image = gr.Image(
                                type="pil",
                                label="Front",
                            )
                            back_image = gr.Image(
                                type="pil",
                                label="Back",
                            )

                        with gr.Row():
                            left_image = gr.Image(
                                type="pil",
                                label="Left",
                            )
                            right_image = gr.Image(
                                type="pil",
                                label="Right",
                            )

                        multi_seed = gr.Number(
                            value=42,
                            precision=0,
                            label="Seed",
                        )

                        multi_pipeline = gr.Radio(
                            choices=[
                                "512",
                                "1024",
                                "1024_cascade",
                            ],
                            value="512",
                            label="Pipeline type",
                        )

                        multi_texture = gr.Radio(
                            choices=[
                                "512",
                                "1024",
                                "2048",
                            ],
                            value="1024",
                            label="Texture size",
                        )

                        fusion_mode = gr.Radio(
                            choices=[
                                "stochastic",
                                "multidiffusion",
                            ],
                            value="stochastic",
                            label="Multi-view fusion",
                            info=(
                                "stochastic = recommended on M4 Pro 24GB; "
                                "multidiffusion = slower and experimental."
                            ),
                        )

                        multi_steps = gr.Slider(
                            minimum=4,
                            maximum=30,
                            value=12,
                            step=1,
                            label="Sampling steps",
                        )

                        multi_button = gr.Button(
                            "Generate 3D from views",
                            variant="primary",
                        )

                    with gr.Column(scale=1):
                        multi_model = gr.Model3D(
                            label="Output GLB",
                            clear_color=[
                                0.1,
                                0.1,
                                0.1,
                                1.0,
                            ],
                        )

                        multi_status = gr.Textbox(
                            label="Status",
                            value=(
                                "Ready. Upload 2-4 views. "
                                "Recommended: Front / Back / Left / Right."
                            ),
                            lines=10,
                            interactive=False,
                        )

                multi_button.click(
                    fn=generate_multi,
                    inputs=[
                        front_image,
                        back_image,
                        left_image,
                        right_image,
                        multi_seed,
                        multi_pipeline,
                        multi_texture,
                        fusion_mode,
                        multi_steps,
                    ],
                    outputs=[
                        multi_model,
                        multi_status,
                    ],
                )

    demo.queue(default_concurrency_limit=1)
    return demo


def main():
    demo = build_demo()

    demo.launch(
        server_name="127.0.0.1",
        server_port=7860,
        share=False,
    )


if __name__ == "__main__":
    main()
