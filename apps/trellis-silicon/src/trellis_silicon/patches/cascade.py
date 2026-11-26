"""Safety guard for the high-resolution TRELLIS cascade on Apple Silicon."""

import os

from .common import TRELLIS_ROOT, read_file, write_file


MARKER = "# CMID_MPS_SAFE_TOKEN_CAP_V3"


def patch_cascade_token_cap():
    """Make ``max_num_tokens`` actually cap the 1024 cascade.

    Upstream stops the resolution-reduction loop immediately at 1024, even
    when the token budget has been exceeded. Large product inputs can then
    reach an MPS batched-matmul crash. Preserve 1024 when it fits, otherwise
    retry at 896, 768, ... down to 512. If even the 512 lattice exceeds the
    cap, retain an evenly-spaced deterministic token subset.
    """
    path = os.path.join(TRELLIS_ROOT, "trellis2/pipelines/trellis2_image_to_3d.py")
    src = read_file(path)

    if MARKER in src:
        print(f"  Already patched: {os.path.relpath(path, TRELLIS_ROOT)}")
        return

    upstream_block = """\
            if num_tokens < max_num_tokens or hr_resolution == 1024:
                if hr_resolution != resolution:
                    print(f\"Due to the limited number of tokens, the resolution is reduced to {hr_resolution}.\")
                break
            hr_resolution -= 128
"""
    v1_block = """\
            # CMID_MPS_SAFE_TOKEN_CAP: bound the high-resolution attention
            # workload before it reaches an unstable MPS batched matmul.
            if num_tokens <= max_num_tokens:
                if hr_resolution != resolution:
                    print(f\"Due to the limited number of tokens, the resolution is reduced to {hr_resolution}.\")
                break
            if hr_resolution <= 512:
                print(
                    f\"Token cap ({max_num_tokens}) is still exceeded at 512; \"
                    \"continuing with the minimum cascade resolution.\"
                )
                break
            hr_resolution -= 128
"""
    v2_block = """\
            # CMID_MPS_SAFE_TOKEN_CAP_V2: bound high-resolution attention
            # before it reaches an unstable MPS batched matmul.
            if num_tokens <= max_num_tokens:
                if hr_resolution != resolution:
                    print(f\"Due to the limited number of tokens, the resolution is reduced to {hr_resolution}.\")
                break
            if hr_resolution > 512:
                hr_resolution -= 128
                continue
            # A very dense image can still exceed the cap at 512. Sampling a
            # sorted, evenly-spaced subset preserves coverage and guarantees
            # that the following high-resolution attention fits in memory.
            original_num_tokens = coords.shape[0]
            stride = max(1, (original_num_tokens + max_num_tokens - 1) // max_num_tokens)
            coords = coords[::stride][:max_num_tokens]
            print(
                f\"Token cap ({max_num_tokens}) reduced high-resolution tokens \"
                f\"from {original_num_tokens} to {coords.shape[0]} at 512.\"
            )
            break
"""
    new = """\
            # CMID_MPS_SAFE_TOKEN_CAP_V3: bound high-resolution attention
            # before it reaches an unstable MPS batched matmul.
            if num_tokens <= max_num_tokens:
                if hr_resolution != resolution:
                    print(f\"Due to the limited number of tokens, the resolution is reduced to {hr_resolution}.\")
                break
            if hr_resolution > 512:
                hr_resolution -= 128
                continue
            # A very dense image can still exceed the cap at 512. Sampling a
            # sorted, evenly-spaced subset preserves coverage and guarantees
            # that the following high-resolution attention fits in memory.
            original_num_tokens = coords.shape[0]
            stride = max(1, (original_num_tokens + max_num_tokens - 1) // max_num_tokens)
            coords = coords[::stride][:max_num_tokens].contiguous()
            print(
                f\"Token cap ({max_num_tokens}) reduced high-resolution tokens \"
                f\"from {original_num_tokens} to {coords.shape[0]} at 512.\"
            )
            break
"""
    if "# CMID_MPS_SAFE_TOKEN_CAP_V2" in src:
        old = v2_block
    elif "# CMID_MPS_SAFE_TOKEN_CAP" in src:
        old = v1_block
    else:
        old = upstream_block
    if old not in src:
        raise RuntimeError("TRELLIS cascade token-cap block was not found; cannot apply MPS safety patch.")

    write_file(path, src.replace(old, new, 1))
