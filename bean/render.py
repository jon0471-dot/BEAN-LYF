"""Real Godot exports and FFmpeg encoding. Only publish checked, complete files."""
from __future__ import annotations

import json
import math
from pathlib import Path
import shutil
import struct
import tempfile
from threading import Event

from PIL import Image, ImageChops, ImageStat

from .engines import GODOT, ROOT, checkpoint, run

FPS = 24
VIEWS = ("portrait.png", "side.png", "back.png")


def _worker(job: Path, mode: str, stop: Event, timeout=120):
    if not GODOT.is_file():
        raise RuntimeError("Install Godot 4.7.2 or set BEAN_GODOT to its executable.")
    # Godot's headless display has only a dummy renderer. Keep the Windows
    # graphics context off the visible desktop and render into a SubViewport.
    driver = (["--headless"] if mode == "glb" else
              ["--rendering-method", "gl_compatibility", "--audio-driver", "Dummy",
               "--position", "-32000,-32000", "--resolution", "24x24", "--disable-vsync"])
    log = job.with_suffix(".log")
    run([GODOT, *driver, "--path", ROOT / "godot", "--log-file", log,
         "--script", "res://render.gd", "--", mode, job], stop, seconds=timeout)
    if log.exists():
        errors = [line for line in log.read_text(encoding="utf8", errors="replace").splitlines()
                  if "SCRIPT ERROR:" in line or "SHADER ERROR:" in line]
        if errors:
            raise RuntimeError(errors[0][:400])


def _job(work: Path, spec: dict, **options) -> Path:
    spec = dict(spec)
    if spec.get("texture_path"):
        texture = Path(spec["texture_path"])
        if str(texture).startswith("\\\\") or not texture.resolve().is_relative_to(work.parent):
            raise ValueError("Texture must be a local asset of this revision.")
        if not texture.is_file() or texture.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            raise ValueError("Invalid material texture.")
        spec["texture_path"] = str(texture.resolve())
    job = work / "job.json"
    job.write_text(json.dumps(dict(spec=spec, **options), allow_nan=False), encoding="utf8")
    return job


def _validate_glb(path: Path, spec: dict) -> dict:
    raw = path.read_bytes()
    if len(raw) < 28:
        raise ValueError("The model is incomplete.")
    magic, version, length, size, tag = struct.unpack_from("<4sIII4s", raw)
    if (magic, version, length, tag) != (b"glTF", 2, len(raw), b"JSON"):
        raise ValueError("Invalid GLB header.")
    end = 20 + size
    doc = json.loads(raw[20:end])
    if end + 8 > length or struct.unpack_from("<I4s", raw, end) != (length - end - 8, b"BIN\0"):
        raise ValueError("Invalid GLB binary chunk.")
    if any("uri" in a for key in ("buffers", "images") for a in doc.get(key, [])):
        raise ValueError("GLB must be self-contained.")
    nodes, meshes = doc["nodes"], doc["meshes"]
    stack = list(doc["scenes"][doc["scene"]]["nodes"])
    seen, names, active = set(), set(), set()
    while stack:
        i = stack.pop()
        if i in seen or not 0 <= i < len(nodes):
            raise ValueError("Broken scene hierarchy.")
        seen.add(i)
        node = nodes[i]
        names.add(node.get("name"))
        if "mesh" in node:
            active.add(node["mesh"])
        stack.extend(node.get("children", []))
    joints = {"Spine", "Head"}
    for part, count in (("Shoulder", spec.get("arms", 2)), ("Wrist", spec.get("arms", 2)),
                        ("Leg", spec.get("legs", 2)), ("Wing", 2 if spec.get("wings") else 0)):
        joints.update(f"{part}{i}" for i in range(int(count)))
    if spec.get("tail", True):
        joints.add("Tail")
    if not joints | {"Skull", "Mouth", "Coat"} <= names or len(active) < 5:
        raise ValueError("The exported scene is missing a required joint or mesh.")
    morphs = set()
    vertices = 0
    for index in active:
        mesh = meshes[index]
        morphs.update(mesh.get("extras", {}).get("targetNames", []))
        for primitive in mesh["primitives"]:
            accessor = doc["accessors"][primitive["attributes"]["POSITION"]]
            if accessor["count"] < 3 or "NORMAL" not in primitive["attributes"]:
                raise ValueError("Invalid mesh attributes.")
            vertices += accessor["count"]
    if not {"Open", "Frown"} <= morphs:
        raise ValueError("Missing mouth blend shapes.")
    clips = {clip["name"]: clip for clip in doc.get("animations", [])}
    animated = {nodes[c["target"]["node"]]["name"] for c in clips.get("Idle", {}).get("channels", [])}
    if not {"Spine", "Head"} <= animated:
        raise ValueError("The idle motion did not reach the exported joints.")
    return dict(meshes=len(active), vertices=vertices, joints=len(joints),
                morphs=sorted(morphs), materials=len(doc["materials"]), views=list(VIEWS),
                animations=list(clips))


def _validate_portrait(path: Path):
    with Image.open(path) as image:
        if image.size != (1024, 1024) or image.mode != "RGBA":
            raise ValueError("Portrait must have a 1024 pixel transparent canvas.")
        alpha = image.getchannel("A")
        box = alpha.getbbox()
        if alpha.getextrema() != (0, 255) or not box or min(box) <= 0 or max(box) >= 1024:
            raise ValueError(f"Off-canvas or empty rendering in {path.name}.")
        if box[3] - box[1] < 250 or max(ImageStat.Stat(image.convert("RGB"), mask=alpha).stddev) < 2:
            raise ValueError("The character did not render correctly.")


def assemble(spec: dict, folder: Path, stop: Event) -> dict:
    checkpoint(stop)
    folder = Path(folder).resolve()
    folder.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        work = Path(tmp)
        job = _job(work, spec)
        _worker(job, "glb", stop)
        result = _validate_glb(work / "character.glb", spec)
        _worker(job, "portrait", stop)
        for view in VIEWS:
            _validate_portrait(work / view)
        checkpoint(stop)
        for name in ("character.glb", *VIEWS):
            (work / name).replace(folder / name)
    return result


def movie(spec: dict, folder: Path, stop: Event, *, seconds=4, speech=None) -> Path:
    checkpoint(stop)
    ffmpeg, ffprobe = shutil.which("ffmpeg"), shutil.which("ffprobe")
    if not ffmpeg or not ffprobe:
        raise RuntimeError("JAZMII requires FFmpeg and ffprobe on PATH.")
    folder = Path(folder).resolve()
    folder.mkdir(exist_ok=True, parents=True)
    seconds = float(seconds)
    envelope, rate, track = [], 30, []
    if speech:
        voice = Path(speech["path"])
        if not voice.is_file() or voice.suffix.lower() != ".wav":
            raise ValueError("The speech soundtrack must be a WAV file.")
        seconds = max(seconds, float(speech["duration"]))
        envelope, rate = speech["envelope"], float(speech["fps"])
        if not 1 <= rate <= 240 or not envelope or any(not 0 <= x <= 1 for x in envelope):
            raise ValueError("Invalid lip synchronization data.")
        track = ["-i", voice.resolve(), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac",
                 "-b:a", "160k", "-af", "apad"]
    if not 0.5 <= seconds <= 60:
        raise ValueError("Turntable duration including narration must be between 0.5 and 60 seconds.")
    frames = math.ceil(seconds * FPS)
    output = folder / "introduction.mp4"
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        work = Path(tmp)
        job = _job(work, spec, frames=frames, fps=FPS, envelope=envelope, envelope_fps=rate)
        _worker(job, "movie", stop, max(120, frames))
        with Image.open(work / "frame-00000.png") as a, Image.open(work / f"frame-{frames//2:05}.png") as b:
            if a.size != (720, 720) or ImageChops.difference(a.convert("RGB"), b.convert("RGB")).getbbox() is None:
                raise ValueError("No camera or character motion was captured.")
        mp4 = work / output.name
        run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error",
             "-framerate", str(FPS), "-i", work / "frame-%05d.png", *track, "-t", str(frames / FPS),
             "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", mp4], stop, seconds=max(120, frames // 2))
        metadata = json.loads(run([ffprobe, "-v", "error", "-show_streams", "-of", "json", mp4], stop))
        streams = {v["codec_type"]: v for v in metadata["streams"]}
        video = streams.get("video", {})
        if (int(video.get("nb_frames", 0)) != frames or video.get("codec_name") != "h264" or
                (speech and streams.get("audio", {}).get("codec_name") != "aac")):
            raise ValueError("Encoded movie failed the stream and frame-count checks.")
        checkpoint(stop)
        mp4.replace(output)
    return output
