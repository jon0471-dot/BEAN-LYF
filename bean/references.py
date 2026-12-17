"""Reference conditioning from approved local images and motion clips."""
from __future__ import annotations

import math
import os
import shutil
import statistics
import subprocess
from collections import Counter
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image, ImageChops, ImageOps, ImageStat

_IMAGES = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".avif"}
_MOVIES = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
_AUDIO = {".mp3", ".m4a", ".wav", ".flac", ".ogg", ".opus", ".aac", ".aif", ".aiff"}
_SIDE = 160
_FRAME = _SIDE * _SIDE * 3


def _read_image(path: Path) -> Image.Image:
    try:
        with Image.open(path, formats=("PNG", "JPEG", "WEBP", "BMP", "GIF", "TIFF", "AVIF")) as src:
            if src.width * src.height > 32_000_000 or max(src.size) > 16384:
                raise ValueError("Resize the image to at most 32 megapixels and 16,384 px per side.")
            src.draft("RGB", (1024, 1024))
            image = ImageOps.exif_transpose(src).convert("RGBA")
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError(f"Cannot decode image reference {path.name}.") from exc
    area = image.getbbox()
    if not area:
        raise ValueError(f"Image reference {path.name} is entirely transparent.")
    if area != (0, 0, image.width, image.height):
        image = image.crop(area)
    image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    return image


def _clip(path: Path) -> tuple[list[Image.Image], float | None, int]:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise ValueError("Install FFmpeg to use a video reference.")
    # Decode one visible video stream. Do not interpret input as a playlist, URL
    # or external data reference. Output is bounded to 48 small RGB frames.
    args = [exe, "-nostdin", "-v", "error", "-threads", "2", "-max_pixels", "32000000",
            "-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi",
            "-t", "8", "-i", str(path), "-map", "0:V:0", "-an", "-sn", "-dn",
            "-vf", f"fps=6,scale={_SIDE}:{_SIDE}:flags=area", "-pix_fmt", "rgb24",
            "-frames:v", "48", "-f", "rawvideo", "pipe:1"]
    try:
        result = subprocess.run(args, timeout=25, capture_output=True,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ValueError(f"Video decoder unavailable or timed out for {path.name}.") from exc
    data = result.stdout
    if result.returncode or not data or len(data) % _FRAME:
        raise ValueError(f"Cannot decode motion reference {path.name}.")
    frames = [Image.frombytes("RGB", (_SIDE, _SIDE), data[i:i + _FRAME])
              for i in range(0, len(data), _FRAME)]
    changes = []
    previous = None
    for frame in frames:
        # Ignore isolated compression noise. Median dampens isolated scene cuts.
        gray = frame.convert("L")
        if previous is not None:
            diff = ImageChops.difference(previous, gray)
            changes.append(ImageStat.Stat(diff).mean[0])
        previous = gray
    speed = None
    if changes:
        amount = max(0, statistics.median(changes) - 0.7)
        speed = round(0.65 + 0.65 * (1 - math.exp(-amount / 13)), 3)
    return [frame.convert("RGBA") for frame in frames[::max(1, len(frames) // 4)][:4]], speed, len(frames)


def _sample(image: Image.Image) -> tuple[list[tuple[int, int, int]], tuple[int, int, int]]:
    """Sample equal mass per view, bias toward the center, suppress flat borders."""
    mini = image.resize((80, 80), Image.Resampling.BOX)
    pixels = list(mini.get_flattened_data())
    edge = [color[:3] for i, color in enumerate(pixels)
            if (i % 80 in (0, 79) or i // 80 in (0, 79)) and color[3] >= 128]
    background = (245, 245, 245)
    flat_border = False
    if len(edge) >= 180:
        background = tuple(round(statistics.median(channel)) for channel in zip(*edge))
        flat_border = sum(math.dist(color, background) < 35 for color in edge) >= len(edge) * .52
    if not flat_border:
        background = (245, 245, 245)
    pool = []
    for i, rgba in enumerate(pixels):
        if rgba[3] < 128:
            continue
        rgb = rgba[:3]
        if flat_border and math.dist(rgb, background) < 35:
            continue
        x, y = i % 80, i // 80
        pool.append(rgb)
        if 15 <= x < 65 and 8 <= y < 72:
            pool.append(rgb)
    if not pool:
        pool = [rgba[:3] for rgba in pixels if rgba[3] > 0]
    if not pool:
        raise ValueError("No visible pixels in the image reference.")
    return [pool[i * len(pool) // 2048] for i in range(2048)], background


def _palette(samples) -> dict:
    combined = Image.new("RGB", (2048, len(samples)))
    combined.putdata([pixel for sample in samples for pixel in sample])
    swatches = combined.quantize(colors=14, method=Image.Quantize.MEDIANCUT)
    palette = swatches.getpalette()
    weights = Counter()
    for count, k in swatches.getcolors():
        rgb = tuple(palette[3 * k:3 * k + 3])
        weights[rgb] += count
    # Combine nearly identical shades split by the quantizer.
    groups = Counter()
    for rgb, count in weights.most_common():
        neighbor = next((c for c in groups if math.dist(c, rgb) < 34), rgb)
        groups[neighbor] += count

    def score(rgb):
        chroma = (max(rgb) - min(rgb)) / 255
        return groups[rgb] * (0.85 + chroma)

    base = max(groups, key=score)
    result = {"color": "#%02x%02x%02x" % base}
    others = [rgb for rgb in groups if math.dist(rgb, base) > 58
              and groups[rgb] > 0.012 * combined.width * combined.height]
    if others:
        accent = max(others, key=lambda rgb: score(rgb) * math.dist(rgb, base))
        result["accent"] = "#%02x%02x%02x" % accent
    return result


def _normalize(image: Image.Image, background: tuple, output_dir: Path) -> str:
    fitted = ImageOps.contain(image, (512, 512), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (512, 512), background)
    canvas.paste(fitted, ((512 - fitted.width) // 2, (512 - fitted.height) // 2),
                 fitted.getchannel("A"))
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / "reference-init.png"
    with NamedTemporaryFile(dir=output_dir, delete=False) as temp:
        path = Path(temp.name)
    try:
        canvas.save(path, format="PNG")
        path.replace(target)
    finally:
        path.unlink(missing_ok=True)
    return str(target.resolve())


def analyze(paths: list[Path], output_dir: Path) -> dict:
    """Extract a shared color palette, optional image conditioning and motion speed.

    The first still conditions image generation. Additional stills have equal
    weight in the palette. If only video is present, use its sampled colors.
    """
    stills, clips, speeds, notes = [], [], [], []
    primary = None
    result = {"observations": notes}
    for item in paths:
        path = Path(item).resolve()
        ext = path.suffix.lower()
        if ext in _AUDIO:
            continue  # register analysis belongs to GANZII
        if not path.is_file():
            raise ValueError(f"Missing reference {path.name}.")
        if ext in _IMAGES:
            image = _read_image(path)
            sample, background = _sample(image)
            if not stills:
                primary = (image, background)
            stills.append(sample)
        elif ext in _MOVIES:
            frames, speed, count = _clip(path)
            clips.append([rgb for frame in frames for rgb in _sample(frame)[0]][::len(frames)])
            if speed is not None:
                speeds.append(speed)
                notes.append(f"Sampled {count} video frames at 6 fps. Estimated motion speed {speed:.2f}×.")
            else:
                notes.append("A single sampled video frame is insufficient to estimate motion.")
        else:
            raise ValueError(f"Unsupported reference type {ext}.")
    if primary is not None:
        result["init_image"] = _normalize(*primary, Path(output_dir))
        notes.append(f"Used {len(stills)} still image(s) for color. The first supplies the 512 px image guide.")
    if stills or clips:
        result.update(_palette(stills or clips))
        colors = " and ".join(result[k] for k in ("color", "accent") if k in result)
        notes.append(f"Estimated reference colors {colors}. Please review visually.")
    if speeds:
        result["speed"] = round(statistics.median(speeds), 3)
    return result
