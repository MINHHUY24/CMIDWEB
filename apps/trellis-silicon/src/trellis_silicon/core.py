"""
Shared core for TRELLIS.2 image-to-3D generation on Apple Silicon.

Supports:
- Single-image generation
- Experimental multi-view generation (2+ reference images)

IMPORTANT: backend/env setup must happen before torch/TRELLIS imports.
"""

import sys
import os

from . import _paths

# Backend/env setup MUST stay before torch/TRELLIS imports.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("ATTN_BACKEND", "naive")
os.environ.setdefault("SPARSE_ATTN_BACKEND", "naive")

try:
    import flex_gemm  # noqa: F401
    os.environ.setdefault("SPARSE_CONV_BACKEND", "flex_gemm")
except (ImportError, RuntimeError):
    os.environ.setdefault("SPARSE_CONV_BACKEND", "none")

sys.path.insert(0, _paths.trellis2_root())
sys.path.append(_paths.stubs_dir())

import gc
import time
from contextlib import contextmanager

import torch
from PIL import Image as PILImage


WATCHDOG_SIGNATURES = (
    "non-zero size",
    "BVH needs at least 8 triangles",
)


def _studio_max_num_tokens():
    """Return the MPS-safe cascade token cap selected by the CMID worker."""
    try:
        configured = int(os.environ.get("CMID_STUDIO_MAX_TOKENS", "49152"))
    except ValueError:
        configured = 49152
    return min(49152, max(4096, configured))


def _balanced_max_num_tokens():
    """Return the MPS-safe direct-1024 sparse-token cap for CMID."""
    try:
        configured = int(os.environ.get("CMID_BALANCED_MAX_TOKENS", "49152"))
    except ValueError:
        configured = 49152
    return min(49152, max(4096, configured))


def _cap_sparse_coords(coords, max_num_tokens, label):
    """Evenly downsample an oversized sparse coordinate set before attention."""
    original_num_tokens = int(coords.shape[0])
    if original_num_tokens <= max_num_tokens:
        return coords

    stride = max(1, (original_num_tokens + max_num_tokens - 1) // max_num_tokens)
    capped = coords[::stride][:max_num_tokens].contiguous()
    print(
        f"{label} token cap ({max_num_tokens}) reduced sparse structure "
        f"from {original_num_tokens} to {int(capped.shape[0])}."
    )
    return capped


class WatchdogEmptyMeshError(Exception):
    """Raised when the decoder produces an empty mesh."""


def watchdog_help_message():
    return (
        "\nERROR: The decoder produced an empty mesh.\n"
        "On Apple Silicon this is almost always the macOS GPU watchdog\n"
        "killing a long-running Metal kernel in the SLat decoder. The Metal\n"
        "error prints to stderr above (look for\n"
        "'kIOGPUCommandBufferCallbackErrorImpactingInteractivity') but does\n"
        "not raise a Python exception, so execution continues with empty\n"
        "tensors and crashes downstream.\n"
        "\n"
        "Workarounds, cheapest first:\n"
        "  1. Run headless — close the lid / unplug external displays and\n"
        "     re-run over SSH. The watchdog tightens with WindowServer load.\n"
        "  2. MTL_CAPTURE_ENABLED=1 trellis-silicon ...\n"
        "  3. SPARSE_CONV_BACKEND=none trellis-silicon ...\n"
        "\n"
        "Tracking issue: https://github.com/sanchez-kim/trellis-silicon/issues\n"
    )


def load_pipeline(pipeline_type, resident=False):
    """Load TRELLIS.2 and place it on MPS."""
    from trellis2.pipelines.trellis2_image_to_3d import Trellis2ImageTo3DPipeline

    pipeline = Trellis2ImageTo3DPipeline.from_pretrained(
        "microsoft/TRELLIS.2-4B",
        pipeline_type=pipeline_type,
    )
    pipeline.low_vram = not resident
    pipeline.to(torch.device("mps"))
    return pipeline


def _sampler_steps(pipeline, sampler_name, steps):
    if steps is not None:
        return int(steps)
    params = getattr(pipeline, f"{sampler_name}_params", None) or {}
    return int(params.get("steps", 12))


def _notify_progress(callback, progress, message):
    if callback is not None:
        callback(float(progress), message)


@contextmanager
def _track_sampling_progress(pipeline, pipeline_type, steps, callback):
    """Report real sampler-step progress without modifying vendored TRELLIS."""
    if callback is None:
        yield
        return

    stage_labels = {
        "sparse_structure_sampler": "Đang tạo cấu trúc không gian…",
        "shape_slat_sampler": "Đang dựng hình học chi tiết…",
        "tex_slat_sampler": "Đang tạo vật liệu và bề mặt…",
    }
    stage_counts = {
        "sparse_structure_sampler": _sampler_steps(
            pipeline, "sparse_structure_sampler", steps
        ),
        "shape_slat_sampler": _sampler_steps(
            pipeline, "shape_slat_sampler", steps
        ) * (2 if pipeline_type == "1024_cascade" else 1),
        "tex_slat_sampler": _sampler_steps(
            pipeline, "tex_slat_sampler", steps
        ),
    }
    total_steps = max(1, sum(stage_counts.values()))
    completed_steps = 0
    originals = []

    for sampler_name, message in stage_labels.items():
        sampler = getattr(pipeline, sampler_name)
        had_override = "sample_once" in getattr(sampler, "__dict__", {})
        previous_override = sampler.__dict__.get("sample_once") if had_override else None
        original = sampler.sample_once

        def tracked_sample_once(*args, _original=original, _message=message, **kwargs):
            nonlocal completed_steps
            result = _original(*args, **kwargs)
            completed_steps += 1
            progress = 5 + 68 * min(completed_steps, total_steps) / total_steps
            _notify_progress(callback, progress, _message)
            return result

        originals.append((sampler, had_override, previous_override))
        sampler.sample_once = tracked_sample_once

    try:
        yield
    finally:
        for sampler, had_override, previous_override in originals:
            if had_override:
                sampler.sample_once = previous_override
            else:
                delattr(sampler, "sample_once")


@contextmanager
def _multi_image_sampler(
    pipeline,
    sampler_name,
    *,
    num_images,
    num_steps,
    mode="stochastic",
):
    """Temporarily adapt one TRELLIS sampler for multi-image conditioning."""
    if num_images < 2:
        raise ValueError("Multi-view generation requires at least 2 images.")
    if mode not in {"stochastic", "multidiffusion"}:
        raise ValueError("fusion_mode must be 'stochastic' or 'multidiffusion'.")

    sampler = getattr(pipeline, sampler_name)
    original = sampler._inference_model

    if mode == "stochastic":
        if num_images > num_steps:
            print(
                f"Warning: {num_images} views > {num_steps} steps "
                f"for {sampler_name}."
            )

        state = {"step": 0}

        def multi_inference(self, model, x_t, t, cond=None, **kwargs):
            if cond is None:
                return original(model, x_t, t, cond=cond, **kwargs)

            idx = state["step"] % num_images
            state["step"] += 1

            return original(
                model,
                x_t,
                t,
                cond=cond[idx : idx + 1],
                **kwargs,
            )

    else:
        # Evaluate each positive view independently, average their prediction,
        # then apply CFG once. This mirrors the experimental multi-image idea
        # without modifying the vendored TRELLIS.2 source tree.
        from trellis2.pipelines import samplers as trellis_samplers

        base_inference = trellis_samplers.FlowEulerSampler._inference_model

        def multi_inference(
            self,
            model,
            x_t,
            t,
            cond=None,
            neg_cond=None,
            guidance_strength=1.0,
            guidance_interval=(0.0, 1.0),
            guidance_rescale=0.0,
            **kwargs,
        ):
            if cond is None:
                return original(
                    model,
                    x_t,
                    t,
                    cond=cond,
                    neg_cond=neg_cond,
                    guidance_strength=guidance_strength,
                    guidance_interval=guidance_interval,
                    guidance_rescale=guidance_rescale,
                    **kwargs,
                )

            predictions = [
                base_inference(
                    self,
                    model,
                    x_t,
                    t,
                    cond=cond[i : i + 1],
                    **kwargs,
                )
                for i in range(cond.shape[0])
            ]

            pred_pos = predictions[0]
            for pred in predictions[1:]:
                pred_pos = pred_pos + pred
            pred_pos = pred_pos / len(predictions)

            if not (guidance_interval[0] <= t <= guidance_interval[1]):
                return pred_pos

            if guidance_strength == 1 or neg_cond is None:
                return pred_pos

            pred_neg = base_inference(
                self,
                model,
                x_t,
                t,
                cond=neg_cond,
                **kwargs,
            )

            if guidance_strength == 0:
                return pred_neg

            pred_cfg = (
                guidance_strength * pred_pos
                + (1 - guidance_strength) * pred_neg
            )

            if guidance_rescale > 0:
                x0_pos = self._pred_to_xstart(x_t, t, pred_pos)
                x0_cfg = self._pred_to_xstart(x_t, t, pred_cfg)
                dims = list(range(1, x0_pos.ndim))
                std_pos = x0_pos.std(dim=dims, keepdim=True)
                std_cfg = x0_cfg.std(dim=dims, keepdim=True)

                if isinstance(std_cfg, torch.Tensor):
                    eps = torch.finfo(std_cfg.dtype).eps
                    std_cfg = std_cfg.clamp_min(eps)

                x0_rescaled = x0_cfg * (std_pos / std_cfg)
                x0 = (
                    guidance_rescale * x0_rescaled
                    + (1 - guidance_rescale) * x0_cfg
                )
                pred_cfg = self._xstart_to_pred(x_t, t, x0)

            return pred_cfg

    sampler._inference_model = multi_inference.__get__(sampler, type(sampler))

    try:
        yield
    finally:
        sampler._inference_model = original


def _prepare_multi_images(pipeline, images):
    prepared = []

    for idx, image in enumerate(images):
        if image is None:
            continue

        if not isinstance(image, PILImage.Image):
            raise TypeError(
                f"View #{idx + 1} must be a PIL image, got {type(image)!r}."
            )

        # Manual multi-view sampling bypasses pipeline.run(), so preprocessing
        # / background removal must be performed explicitly for every view.
        prepared.append(pipeline.preprocess_image(image))

    if len(prepared) < 2:
        raise ValueError("Please provide at least 2 valid views.")

    return prepared


def _multi_cond(pipeline, images, resolution):
    conds = [
        pipeline.get_cond([image], resolution)["cond"]
        for image in images
    ]

    stacked = torch.cat(conds, dim=0)

    return {
        "cond": stacked,
        "neg_cond": torch.zeros_like(stacked[:1]),
    }


@torch.no_grad()
def _run_multi_pipeline(
    pipeline,
    images,
    *,
    seed,
    pipeline_type,
    fusion_mode,
    steps=None,
):
    if pipeline_type not in {"512", "1024", "1024_cascade"}:
        raise ValueError(
            "pipeline_type must be 512, 1024, or 1024_cascade."
        )

    images = _prepare_multi_images(pipeline, images)
    num_images = len(images)

    print(
        f"\nMulti-view: {num_images} images | "
        f"pipeline={pipeline_type} | fusion={fusion_mode}"
    )

    torch.manual_seed(int(seed))

    cond_512 = _multi_cond(pipeline, images, 512)

    cond_1024 = (
        _multi_cond(pipeline, images, 1024)
        if pipeline_type != "512"
        else None
    )

    params = {"steps": int(steps)} if steps is not None else {}

    ss_steps = _sampler_steps(
        pipeline,
        "sparse_structure_sampler",
        steps,
    )
    shape_steps = _sampler_steps(
        pipeline,
        "shape_slat_sampler",
        steps,
    )
    tex_steps = _sampler_steps(
        pipeline,
        "tex_slat_sampler",
        steps,
    )

    ss_res = {
        "512": 32,
        "1024": 64,
        "1024_cascade": 32,
    }[pipeline_type]

    # Stage 1: sparse structure.
    with _multi_image_sampler(
        pipeline,
        "sparse_structure_sampler",
        num_images=num_images,
        num_steps=ss_steps,
        mode=fusion_mode,
    ):
        coords = pipeline.sample_sparse_structure(
            cond_512,
            ss_res,
            num_samples=1,
            sampler_params=params,
        )
    if pipeline_type == "1024":
        coords = _cap_sparse_coords(
            coords,
            _balanced_max_num_tokens(),
            "Balanced",
        )

    # Stage 2: shape.
    if pipeline_type == "512":
        with _multi_image_sampler(
            pipeline,
            "shape_slat_sampler",
            num_images=num_images,
            num_steps=shape_steps,
            mode=fusion_mode,
        ):
            shape_slat = pipeline.sample_shape_slat(
                cond_512,
                pipeline.models["shape_slat_flow_model_512"],
                coords,
                params,
            )

        tex_cond = cond_512
        tex_model = pipeline.models["tex_slat_flow_model_512"]
        resolution = 512

    elif pipeline_type == "1024":
        with _multi_image_sampler(
            pipeline,
            "shape_slat_sampler",
            num_images=num_images,
            num_steps=shape_steps,
            mode=fusion_mode,
        ):
            shape_slat = pipeline.sample_shape_slat(
                cond_1024,
                pipeline.models["shape_slat_flow_model_1024"],
                coords,
                params,
            )

        tex_cond = cond_1024
        tex_model = pipeline.models["tex_slat_flow_model_1024"]
        resolution = 1024

    else:
        # 1024 cascade: low-res shape -> upsample -> high-res refinement.
        with _multi_image_sampler(
            pipeline,
            "shape_slat_sampler",
            num_images=num_images,
            num_steps=shape_steps,
            mode=fusion_mode,
        ):
            shape_slat, resolution = pipeline.sample_shape_slat_cascade(
                cond_512,
                cond_1024,
                pipeline.models["shape_slat_flow_model_512"],
                pipeline.models["shape_slat_flow_model_1024"],
                512,
                1024,
                coords,
                params,
                max_num_tokens=_studio_max_num_tokens(),
            )

        tex_cond = cond_1024
        tex_model = pipeline.models["tex_slat_flow_model_1024"]

    # Stage 3: PBR/material latent.
    with _multi_image_sampler(
        pipeline,
        "tex_slat_sampler",
        num_images=num_images,
        num_steps=tex_steps,
        mode=fusion_mode,
    ):
        tex_slat = pipeline.sample_tex_slat(
            tex_cond,
            tex_model,
            shape_slat,
            params,
        )

    # Reduce unified-memory pressure before decode.
    del cond_512
    if cond_1024 is not None:
        del cond_1024
    del tex_cond

    gc.collect()

    try:
        torch.mps.empty_cache()
    except Exception:
        pass

    return pipeline.decode_latent(
        shape_slat,
        tex_slat,
        resolution,
    )


def _export_mesh(
    mesh_out,
    *,
    gen_time,
    texture_size,
    no_texture,
    output_base,
    max_faces=None,
    progress_callback=None,
):
    """Bake/export a generated TRELLIS mesh. Shared by single + multi view."""
    verts = mesh_out.vertices.cpu().numpy()
    faces = mesh_out.faces.cpu().numpy()

    if verts.shape[0] == 0 or faces.shape[0] == 0:
        raise WatchdogEmptyMeshError(watchdog_help_message())

    _notify_progress(
        progress_callback,
        80,
        "Đang giải mã và tối ưu lưới 3D…",
    )

    print(
        f"\nMesh: {verts.shape[0]:,} vertices, "
        f"{faces.shape[0]:,} triangles"
    )
    print(f"Generation time: {gen_time:.1f}s")

    result = {
        "glb_path": None,
        "basecolor_path": None,
        "verts": verts,
        "faces": faces,
        "vertices": int(verts.shape[0]),
        "triangles": int(faces.shape[0]),
        "gen_time": gen_time,
        "bake_time": None,
        "backend": None,
    }

    has_voxels = hasattr(mesh_out, "attrs") and mesh_out.attrs is not None
    tex_size = int(texture_size)

    if has_voxels and not no_texture:
        use_metal = False

        try:
            import o_voxel.postprocess

            backend = getattr(
                o_voxel.postprocess,
                "_BACKEND",
                None,
            )
            has_dr = getattr(
                o_voxel.postprocess,
                "_HAS_DR",
                False,
            )

            use_metal = backend == "metal" and has_dr

            if use_metal and not getattr(
                o_voxel.postprocess,
                "_HAS_FLEX_GEMM",
                False,
            ):
                import torch.nn.functional as _F_gs

                def _gs3d_fix(
                    feats,
                    coords,
                    shape,
                    grid,
                    mode="trilinear",
                ):
                    B, C = shape[0], shape[1]
                    D, H, W = shape[2], shape[3], shape[4]
                    device = feats.device

                    dense_vol = torch.zeros(
                        B,
                        C,
                        D,
                        H,
                        W,
                        dtype=feats.dtype,
                        device=device,
                    )

                    batch_idx = coords[:, 0].long()
                    cx = coords[:, 1].long()
                    cy = coords[:, 2].long()
                    cz = coords[:, 3].long()

                    dense_vol[
                        batch_idx,
                        :,
                        cx,
                        cy,
                        cz,
                    ] = feats

                    grid_norm = torch.stack(
                        [
                            grid[..., 2] / (W - 1) * 2 - 1,
                            grid[..., 1] / (H - 1) * 2 - 1,
                            grid[..., 0] / (D - 1) * 2 - 1,
                        ],
                        dim=-1,
                    ).reshape(B, 1, 1, -1, 3)

                    sampled = _F_gs.grid_sample(
                        dense_vol,
                        grid_norm,
                        mode="bilinear",
                        align_corners=True,
                        padding_mode="border",
                    )

                    M = grid.shape[1]

                    return (
                        sampled.reshape(B, C, M)
                        .permute(0, 2, 1)
                        .reshape(B * M, C)
                    )

                o_voxel.postprocess._grid_sample_3d = _gs3d_fix

        except (ImportError, AttributeError):
            use_metal = False

        glb_path = f"{output_base}.glb"
        t_bake = time.time()

        bake_max_faces = max(
            1,
            int(
                max_faces
                if max_faces is not None
                else os.environ.get("BAKE_MAX_FACES", "200000")
            ),
        )

        _notify_progress(
            progress_callback,
            85,
            "Đang tối ưu lưới và tạo texture…",
        )

        if use_metal:
            try:
                print(
                    f"\nBaking PBR textures via Metal "
                    f"({tex_size}x{tex_size})..."
                )

                import o_voxel
                import fast_simplification

                verts_np = mesh_out.vertices.cpu().numpy()
                faces_np = mesh_out.faces.cpu().numpy()

                target_faces = min(
                    bake_max_faces,
                    len(faces_np),
                )

                if len(faces_np) > target_faces:
                    ratio = 1.0 - (
                        target_faces / len(faces_np)
                    )

                    print(
                        f"  Simplifying mesh: "
                        f"{len(faces_np):,} -> "
                        f"~{target_faces:,} faces"
                    )

                    simp_verts, simp_faces = (
                        fast_simplification.simplify(
                            verts_np,
                            faces_np,
                            ratio,
                        )
                    )

                    simp_verts_t = (
                        torch.from_numpy(simp_verts)
                        .float()
                        .to(mesh_out.vertices.device)
                    )

                    simp_faces_t = (
                        torch.from_numpy(
                            simp_faces.astype("int32")
                        )
                        .to(mesh_out.faces.device)
                    )
                else:
                    simp_verts_t = mesh_out.vertices
                    simp_faces_t = mesh_out.faces

                glb = o_voxel.postprocess.to_glb(
                    vertices=simp_verts_t.cpu(),
                    faces=simp_faces_t.cpu(),
                    attr_volume=mesh_out.attrs.cpu(),
                    coords=mesh_out.coords.cpu(),
                    attr_layout=mesh_out.layout,
                    voxel_size=mesh_out.voxel_size,
                    aabb=[
                        [-0.5, -0.5, -0.5],
                        [0.5, 0.5, 0.5],
                    ],
                    decimation_target=target_faces,
                    texture_size=tex_size,
                    verbose=True,
                )

                _notify_progress(
                    progress_callback,
                    96,
                    "Đang đóng gói mô hình GLB…",
                )
                glb.export(glb_path)

                print(f"  Saved: {glb_path}")
                result["backend"] = "metal"

            except RuntimeError as e:
                print(f"\n  Metal bake failed: {e}")
                print(
                    "  Falling back to KDTree texture baker..."
                )
                use_metal = False

        if not use_metal:
            print(
                f"\nBaking PBR textures via KDTree "
                f"({tex_size}x{tex_size})..."
            )

            from .backends.texture_baker import (
                uv_unwrap,
                bake_texture,
                export_glb_with_texture,
            )

            voxel_coords = mesh_out.coords.cpu().float()
            voxel_attrs = mesh_out.attrs.cpu().float()
            origin = mesh_out.origin.cpu().float()
            vs = mesh_out.voxel_size

            bake_verts, bake_faces = verts, faces

            target_faces = min(
                bake_max_faces,
                len(faces),
            )

            if len(faces) > target_faces:
                try:
                    import fast_simplification

                    ratio = 1.0 - (
                        target_faces / len(faces)
                    )

                    print(
                        f"  Simplifying mesh: "
                        f"{len(faces):,} -> "
                        f"~{target_faces:,} faces"
                    )

                    bake_verts, bake_faces = (
                        fast_simplification.simplify(
                            verts,
                            faces,
                            ratio,
                        )
                    )

                except ImportError:
                    print(
                        "  Warning: fast_simplification not installed, "
                        "UV unwrapping full mesh (slow)"
                    )

            print("  UV unwrapping with xatlas...")

            new_verts, new_faces, uvs, _vmapping = (
                uv_unwrap(
                    bake_verts,
                    bake_faces,
                )
            )

            print(
                f"  UV unwrap: "
                f"{len(verts):,} -> "
                f"{len(new_verts):,} vertices"
            )

            base_color_img, mr_img, _mask = bake_texture(
                new_verts,
                new_faces,
                uvs,
                voxel_coords.numpy(),
                voxel_attrs.numpy(),
                origin.numpy(),
                vs,
                texture_size=tex_size,
            )

            _notify_progress(
                progress_callback,
                94,
                "Đang đóng gói mô hình GLB…",
            )

            basecolor_path = (
                f"{output_base}_basecolor.png"
            )

            PILImage.fromarray(
                base_color_img
            ).save(basecolor_path)

            export_glb_with_texture(
                new_verts,
                new_faces,
                uvs,
                base_color_img,
                mr_img,
                glb_path,
            )

            print(f"  Saved: {glb_path}")

            result["basecolor_path"] = basecolor_path
            result["backend"] = "kdtree"

        t_bake_total = time.time() - t_bake

        print(
            f"  Bake time: "
            f"{t_bake_total:.0f}s"
        )

        result["glb_path"] = glb_path
        result["bake_time"] = t_bake_total

    else:
        print(
            "\nExporting geometry without PBR texture baking..."
        )

        import trimesh

        glb_path = f"{output_base}.glb"

        tm = trimesh.Trimesh(
            vertices=verts,
            faces=faces,
        )

        tm.export(glb_path)

        print(f"Saved: {glb_path}")

        result["glb_path"] = glb_path
        result["backend"] = "vertex_colors"

    _notify_progress(
        progress_callback,
        99,
        "Đang hoàn tất tệp mô hình…",
    )

    return result


def generate_glb(
    pipeline,
    image,
    *,
    seed,
    pipeline_type,
    texture_size,
    no_texture=False,
    output_base,
    steps=None,
    max_faces=None,
    progress_callback=None,
):
    """Normal single-image generation."""
    t0 = time.time()

    sampler_overrides = (
        {"steps": int(steps)}
        if steps is not None
        else {}
    )

    try:
        _notify_progress(
            progress_callback,
            2,
            "Đang phân tích ảnh đầu vào…",
        )
        with _track_sampling_progress(
            pipeline,
            pipeline_type,
            steps,
            progress_callback,
        ):
            outputs = pipeline.run(
                image,
                seed=int(seed),
                pipeline_type=pipeline_type,
                sparse_structure_sampler_params=sampler_overrides,
                shape_slat_sampler_params=sampler_overrides,
                tex_slat_sampler_params=sampler_overrides,
            )

    except (IndexError, AssertionError) as e:
        msg = str(e)

        if any(
            sig in msg
            for sig in WATCHDOG_SIGNATURES
        ):
            raise WatchdogEmptyMeshError(
                watchdog_help_message()
            ) from e

        raise

    gen_time = time.time() - t0

    mesh_out = (
        outputs[0]
        if isinstance(outputs, list)
        else outputs
    )

    return _export_mesh(
        mesh_out,
        gen_time=gen_time,
        texture_size=texture_size,
        no_texture=no_texture,
        output_base=output_base,
        max_faces=max_faces,
        progress_callback=progress_callback,
    )


def generate_multi_glb(
    pipeline,
    images,
    *,
    seed,
    pipeline_type,
    texture_size,
    fusion_mode="stochastic",
    no_texture=False,
    output_base,
    steps=None,
    max_faces=None,
    progress_callback=None,
):
    """Generate one GLB from multiple reference views of the same product.

    Recommended for M4 Pro 24GB:
        pipeline_type="512"
        texture_size=1024
        fusion_mode="stochastic"
        steps=12
    """
    images = [
        image
        for image in images
        if image is not None
    ]

    if len(images) < 2:
        raise ValueError(
            "Multi-view generation requires at least 2 images."
        )

    t0 = time.time()

    try:
        _notify_progress(
            progress_callback,
            2,
            "Đang phân tích các góc ảnh đầu vào…",
        )
        with _track_sampling_progress(
            pipeline,
            pipeline_type,
            steps,
            progress_callback,
        ):
            outputs = _run_multi_pipeline(
                pipeline,
                images,
                seed=int(seed),
                pipeline_type=pipeline_type,
                fusion_mode=fusion_mode,
                steps=steps,
            )

    except (IndexError, AssertionError) as e:
        msg = str(e)

        if any(
            sig in msg
            for sig in WATCHDOG_SIGNATURES
        ):
            raise WatchdogEmptyMeshError(
                watchdog_help_message()
            ) from e

        raise

    gen_time = time.time() - t0

    mesh_out = (
        outputs[0]
        if isinstance(outputs, list)
        else outputs
    )

    return _export_mesh(
        mesh_out,
        gen_time=gen_time,
        texture_size=texture_size,
        no_texture=no_texture,
        output_base=output_base,
        max_faces=max_faces,
        progress_callback=progress_callback,
    )
