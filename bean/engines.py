"""One local inference job at a time across both processes. No HTTP listener."""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time

from PIL import Image, ImageStat

ROOT = Path(__file__).resolve().parents[1]
GODOT = Path(os.environ.get("BEAN_GODOT", ROOT / ".tools/Godot_v4.7.2-stable_win64.exe"))
QWEN = Path(os.environ.get("BEAN_QWEN", ROOT / ".models/qwen.gguf"))
SD = Path(os.environ.get("BEAN_SD_MODEL", ROOT / ".models/sd15.safetensors"))
SDCLI = Path(os.environ.get("BEAN_SD_CLI", ROOT / ".tools/sd/sd-cli.exe"))
LLAMA = os.environ.get("BEAN_LLAMA") or shutil.which("llama-completion")
DATA = Path(os.environ.get("BEAN_HOME", Path(os.environ.get("LOCALAPPDATA", ROOT / ".data")) / "BEAN LYF Studio")).resolve()


class Stopped(Exception):
    pass


def checkpoint(stop):
    if stop.is_set():
        raise Stopped("Stopped by user.")


def run(args, stop, seconds=120, cwd=None):
    checkpoint(stop)
    with subprocess.Popen([str(x) for x in args], stdin=subprocess.DEVNULL, cwd=cwd,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as proc:
        until = time.monotonic() + seconds
        while True:
            try:
                output, errors = proc.communicate(timeout=0.12)
                break
            except subprocess.TimeoutExpired:
                if stop.is_set() or time.monotonic() > until:
                    proc.kill()
                    proc.communicate()
                    checkpoint(stop)
                    raise RuntimeError(f"{Path(args[0]).name} timed out.")
        checkpoint(stop)
        if proc.returncode:
            detail = (errors or output).decode("utf8", "replace").strip()[-420:]
            raise RuntimeError(f"{Path(args[0]).name} exited with {proc.returncode}. {detail}")
        return output


@contextlib.contextmanager
def compute_slot(stop):
    # OS releases the lock even when either worker dies.
    import msvcrt
    DATA.mkdir(parents=True, exist_ok=True)
    with (DATA / "compute.lock").open("a+b") as lock:
        lock.seek(0)
        while True:
            checkpoint(stop)
            try:
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                break
            except OSError:
                stop.wait(0.12)
        try:
            yield
        finally:
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def available():
    return {"language": bool(LLAMA and QWEN.is_file()), "image": SDCLI.is_file() and SD.is_file(),
            "video": bool(shutil.which("ffmpeg") and shutil.which("ffprobe") and GODOT.is_file()),
            "godot": GODOT.is_file()}


def complete(system, text, stop, *, limit=300, schema=None):
    if not available()["language"]:
        raise RuntimeError("RIISHE needs local Qwen GGUF and llama-completion. Run setup first.")
    def escape(s):
        return s.replace("<|", "< |").replace("|>", "| >")
    prompt = (f"<|im_start|>system\n{escape(system)}<|im_end|>\n"
              f"<|im_start|>user\n{escape(text)}<|im_end|>\n<|im_start|>assistant\n")
    with compute_slot(stop), tempfile.TemporaryDirectory(dir=DATA) as folder:
        prompt_file = Path(folder) / "prompt.txt"
        prompt_file.write_text(prompt, encoding="utf-8")
        args = [LLAMA, "-m", QWEN, "--no-display-prompt", "--no-conversation", "--no-warmup",
                "--no-escape", "-c", "4096", "-n", str(limit), "--temp", "0.2", "-s", "272",
                "-f", prompt_file]
        if schema:
            schema_file = Path(folder) / "schema.json"
            schema_file.write_text(json.dumps(schema), encoding="ascii")
            args.extend(["--json-schema-file", schema_file])
        out = run(args, stop, 180).decode("utf-8", "replace")
        out = out.split("[end of text]")[0].strip()
        if not out:
            raise RuntimeError("RIISHE returned no text.")
        return out


def concept(prompt, target, seed, stop, init=None):
    if not available()["image"]:
        raise RuntimeError("LAXII needs a local image model and sd-cli. Run setup first.")
    # Never let a path, flag or output filename originate from a model response.
    target = Path(target)
    with compute_slot(stop), tempfile.TemporaryDirectory(dir=DATA) as tmp:
        request = Path(tmp) / "prompt.txt"
        request.write_text(prompt[:1600], encoding="utf-8")
        args = [SDCLI, "-m", SD, "--prompt-file", request, "-o", "concept.png",
                "-n", "text, caption, watermark, blurry, duplicated, cropped, low quality",
                "--sampling-method", "euler_a", "--steps", "20", "--cfg-scale", "7.0",
                "-s", str(int(seed) % 2147483647), "-W", "512", "-H", "512"]
        if init:
            args.extend(["-i", Path(init).resolve(), "--strength", "0.52"])
        run(args, stop, 420, tmp)
        with Image.open(Path(tmp) / "concept.png") as img:
            img.load()
            if img.size != (512, 512) or max(ImageStat.Stat(img.convert("RGB")).stddev) < 2:
                raise ValueError("The generated concept failed the size or contrast check.")
            img.convert("RGB").save(target, "PNG")
    return target
