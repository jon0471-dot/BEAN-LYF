"""GANZII: local speech, microphone capture and sound design for BEAN LYF.

All entry points are synchronous for use by background jobs. This module never
plays sound or starts listening on import. Captured speech stays in memory.
"""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import wave
from array import array
from collections import Counter
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Event
from time import monotonic

from .voice_support.install_whisper import MODEL

LANGUAGES = {"en": "English", "ta": "Tamil", "hi": "Hindi", "ml": "Malayalam",
             "te": "Telugu", "kn": "Kannada"}
_SCRIPTS = {0x0900: "hi", 0x0B80: "ta", 0x0C00: "te", 0x0C80: "kn", 0x0D00: "ml"}
_VARIANTS = ("f2", "f3", "f4", "m1", "m3", "m4")
_SUPPORT = Path(__file__).resolve().parent / "voice_support"
_FPS = 30


class VoiceError(RuntimeError):
    """Speakable failure. No fabricated transcripts or replacement voices."""


def _language(value: str) -> str:
    code = str(value).strip().lower().replace("_", "-").split("-")[0]
    if code == "auto" or code in LANGUAGES:
        return code
    for key, name in LANGUAGES.items():
        if code == name.lower():
            return key
    raise VoiceError(f"Unsupported speech language: {value}")


def _script(char: str) -> str | None:
    if char.isascii() and char.isalpha():
        return "en"
    return _SCRIPTS.get(ord(char) & ~127)


def detect_language(text: str, fallback: str = "en") -> str:
    """Detect the dominant supported writing system, without any network call."""
    counts = Counter(key for char in text if (key := _script(char)))
    return counts.most_common(1)[0][0] if counts else _language(fallback)


def _segments(text: str, language: str) -> list[tuple[str, str]]:
    if language != "auto":
        return [(language, text)]
    chunks = []
    start = 0
    current = None
    for i, char in enumerate(text):
        key = _script(char)
        if key and key != current:
            if current:
                chunks.append((current, text[start:i]))
                start = i
            current = key
    chunks.append((current or "en", text[start:]))
    return chunks


def _model() -> Path:
    return Path(os.environ.get("BEAN_WHISPER_MODEL") or MODEL).resolve()


def _run(args, data=None, *, cwd=None, cancel=None, timeout=30) -> bytes:
    if cancel and cancel.is_set():
        raise VoiceError("Voice operation cancelled.")
    try:
        with subprocess.Popen(args, cwd=cwd, stdin=subprocess.PIPE if data is not None
                              else subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as job:
            deadline = monotonic() + timeout
            while True:
                try:
                    out, error = job.communicate(data, timeout=0.1 if cancel else timeout)
                    break
                except subprocess.TimeoutExpired:
                    data = None
                    if (cancel and cancel.is_set()) or monotonic() >= deadline:
                        job.kill()
                        job.communicate()
                        raise VoiceError("Voice operation cancelled." if cancel and cancel.is_set()
                                         else "Voice operation timed out.") from None
            if cancel and cancel.is_set():
                raise VoiceError("Voice operation cancelled.")
            if job.returncode:
                detail = error.decode("utf-8", "replace").strip().splitlines()
                raise VoiceError(detail[-1][:240] if detail else "Local audio processing failed.")
            return out
    except OSError as exc:
        raise VoiceError(f"Local audio tool unavailable. {exc}") from exc


def _ffmpeg() -> list[str]:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise VoiceError("Install FFmpeg with the whisper filter and add it to PATH.")
    return [exe, "-nostdin", "-hide_banner", "-loglevel", "error"]


@lru_cache(maxsize=1)
def _whisper_filter() -> bool:
    try:
        return b"Filter whisper" in _run(_ffmpeg() + ["-h", "filter=whisper"], timeout=5)
    except VoiceError:
        return False


def capabilities() -> dict:
    """Probe software only. Does not attempt to activate the microphone."""
    installed = importlib.util.find_spec("espeakng_loader") is not None
    model = _model()
    recognizer = _whisper_filter() and model.is_file()
    return {"languages": LANGUAGES.copy(), "tts": installed, "stt": recognizer,
            "synthesis": "eSpeak NG" if installed else None,
            "recognition": "whisper.cpp" if recognizer else None,
            "model": model.name if model.is_file() else None,
            "microphone_supported": sys.platform == "win32" and recognizer,
            "effects": True, "offline": True}


def _decode(path: str | Path, *, rate: int, seconds: int, cancel=None) -> bytes:
    source = Path(path).resolve()
    if not source.is_file():
        raise VoiceError("The selected audio file does not exist.")
    # Never treat uploaded files as URL playlists or instructions.
    formats = "wav,mp3,flac,ogg,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,aiff"
    pcm = _run(_ffmpeg() + ["-protocol_whitelist", "file,pipe", "-format_whitelist",
                            formats, "-i", str(source), "-map", "0:a:0", "-vn", "-t",
                            str(seconds), "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"],
               cancel=cancel)
    if not pcm:
        raise VoiceError("The selected audio track is empty.")
    return pcm


def _pitch(reference) -> int:
    """Median fundamental frequency of voiced windows, for register selection."""
    samples = array("h", _decode(reference, rate=8000, seconds=12))
    if len(samples) < 800:
        raise VoiceError("Use at least 0.1 seconds of clear spoken audio.")
    peaks = []
    for i in range(0, len(samples) - 400, max(400, len(samples) // 36)):
        frame = samples[i:i + 400]
        base = frame[:280]
        energy = sum(v * v for v in base)
        if energy < 280 * 100**2:
            continue
        correlations = []
        for lag in range(21, 116):
            block = frame[lag:lag + len(base)]
            strength = math.sqrt(energy * sum(v * v for v in block))
            correlations.append(sum(a * b for a, b in zip(base, block)) / (strength or 1))
        threshold = max(0.5, 0.94 * max(correlations))
        for j in range(1, len(correlations) - 1):
            if (correlations[j] >= threshold and
                    correlations[j - 1] < correlations[j] >= correlations[j + 1]):
                peaks.append(8000 / (21 + j))
                break
    if not peaks:
        raise VoiceError("No stable pitch found. Use a clear, single-speaker recording.")
    return round(statistics.median(peaks))


def make_profile(identity: str, description: str = "", reference=None) -> dict:
    """Stable, JSON-safe voice. A reference influences register, never clones a speaker."""
    seed = hashlib.sha256(str(identity).encode("utf-8")).digest()
    description = description.casefold()
    variant = _VARIANTS[seed[0] % len(_VARIANTS)]
    pitch = 43 + seed[1] % 15
    tempo = 148 + seed[2] % 22
    if re.search(r"\b(deep|low|baritone|masculine|male)\b", description):
        variant, pitch = "m3", 34
    elif re.search(r"\b(high|bright|soprano|feminine|female)\b", description):
        variant, pitch = "f3", 62
    if re.search(r"\b(gentle|slow|soft|sleepy|calm)\b", description):
        tempo = 137
    elif re.search(r"\b(quick|rapid|fast|lively|energetic)\b", description):
        tempo = 185
    profile = {"engine": "espeak-ng", "variant": variant, "pitch": pitch, "rate": tempo,
               "range": 18 if "robot" in description else 48 + seed[3] % 17,
               "chime_hz": 260 + seed[4]}
    if reference is not None:
        hz = _pitch(reference)
        profile.update(reference_pitch_hz=hz, pitch=max(22, min(78, round(hz / 3.5))),
                       variant="m3" if hz < 165 else "f3")
    return profile


def _wave_result(pcm: bytes, rate: int, output_path, **metadata) -> dict:
    if not pcm or len(pcm) % 2:
        raise VoiceError("The audio engine returned an invalid waveform.")
    samples = array("h", pcm)
    indices = range(0, len(samples) * _FPS, rate)
    intensity = []
    for start in indices:
        group = samples[start // _FPS:(start + rate) // _FPS]
        intensity.append(math.sqrt(sum(x * x for x in group) / len(group)))
    peak = max(intensity)
    if peak < 1:
        raise VoiceError("The audio engine returned silence.")
    envelope = [round(min(1.0, max(0.0, rms / peak - 0.015) ** 0.65), 4)
                for rms in intensity]
    target = Path(output_path).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as out:
        temp = Path(out.name)
    try:
        with wave.open(str(temp), "wb") as wav:
            wav.setparams((1, 2, rate, 0, "NONE", ""))
            wav.writeframes(pcm)
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)
    return dict(path=str(target), duration=round(len(samples) / rate, 6),
                envelope=envelope, fps=_FPS, **metadata)


# Changes relative to the persisted identity, in words per minute and pitch units.
_PROSODY = {
    "happy": (12, 6, 10), "excited": (28, 12, 19), "curious": (-6, 5, 14),
    "surprised": (15, 15, 20), "sad": (-23, -10, -18), "angry": (16, -6, 15),
    "sleepy": (-32, -11, -24), "playful": (21, 9, 16), "shy": (-21, 2, -8),
    "thinking": (-11, -4, -8), "empathetic": (-16, -2, -10),
    "confused": (-13, 4, 18), "frustrated": (9, -8, 16), "afraid": (10, 11, 17),
    "confident": (5, -4, 6), "laughing": (21, 9, 18), "crying": (-24, 5, 15),
}
_MOODS = {
    "happiness": "happy", "excitement": "excited", "curiosity": "curious",
    "surprise": "surprised", "confusion": "confused", "concentration": "thinking",
    "sadness": "sad", "anger": "angry", "frustration": "frustrated", "fear": "afraid",
    "shyness": "shy", "confidence": "confident", "empathy": "empathetic",
    "playfulness": "playful", "calmness": "calm", "sleepiness": "sleepy",
    "laughter": "laughing", "praise": "excited", "criticism": "sad",
    "failure": "frustrated", "success": "happy",
}


def synthesize(text: str, output_path, profile=None, *, language="auto",
               emotion="calm", cancel: Event | None = None) -> dict:
    if not text.strip() or "\x00" in text or len(text) > 4000:
        raise VoiceError("Use a nonempty speech message of up to 4,000 characters.")
    if not importlib.util.find_spec("espeakng_loader"):
        raise VoiceError("Install espeakng-loader from requirements.txt to enable speech.")
    profile = profile or make_profile("default")
    variant = profile["variant"]
    if variant not in _VARIANTS:
        raise VoiceError("Unknown voice variant.")
    language = _language(language)
    chunks = _segments(text, language)
    segments = [("en-us+" + variant if code == "en" else code + "+" + variant, part)
                for code, part in chunks]
    mood = str(emotion).lower()
    dr, dp, ds = _PROSODY.get(_MOODS.get(mood, mood), (0, 0, 0))
    params = [max(90, min(230, int(profile["rate"]) + dr)), 90,
              max(5, min(95, int(profile["pitch"]) + dp)),
              max(5, min(95, int(profile["range"]) + ds))]
    body = json.dumps({"segments": segments, "parameters": params}).encode("utf-8")
    audio = _run([sys.executable, "-I", str(_SUPPORT / "speak.py")], body, cancel=cancel)
    with wave.open(io.BytesIO(audio), "rb") as wav:
        return _wave_result(wav.readframes(wav.getnframes()), wav.getframerate(), output_path,
                            voice=f"eSpeak NG +{variant}",
                            language=detect_language(text) if language == "auto" else language,
                            languages=[code for code, _ in chunks], engine="eSpeak NG")


def sound_effect(output_path, profile=None, *, emotion="happy", duration=1.0) -> dict:
    duration = float(duration)
    if not 0.05 <= duration <= 30:
        raise VoiceError("Sound effect duration must be 0.05 to 30 seconds.")
    rate = 22050
    count = round(rate * duration)
    base = (profile or make_profile("default"))["chime_hz"]
    emotion = _MOODS.get(emotion, emotion)
    notes = {"sad": (7, 3, 0), "curious": (0, 7, 5, 12), "excited": (0, 4, 7, 12, 16),
             "sleepy": (0, -5), "angry": (1, 0, -5), "calm": (0, 7)}.get(emotion, (0, 4, 7, 12))
    pcm = array("h")
    for i in range(count):
        index, offset = divmod(i * len(notes), count)
        phase = offset / count
        t = phase * duration / len(notes)
        angle = math.tau * base * 2 ** (notes[index] / 12) * t
        gain = min(1.0, 50 * phase) * math.exp(-3 * phase) * min(1.0, 40 * (1 - phase))
        pcm.append(round(14800 * gain * (math.sin(angle) + 0.23 * math.sin(angle * 2.01))))
    return _wave_result(pcm.tobytes(), rate, output_path, voice=f"Chime {base} Hz",
                        language=None, engine="GANZII oscillator")


def _recognizer() -> Path:
    model = _model()
    if not model.is_file():
        raise VoiceError("Offline Whisper is missing. Run bean/voice_support/install_whisper.py.")
    # The filename is passed into a filter graph. The directory only goes to cwd.
    if not re.fullmatch(r"[\w.-]+", model.name):
        raise VoiceError("Use a Whisper model filename containing only letters, digits, dots, _ or -.")
    if not _whisper_filter():
        raise VoiceError("Install a build of FFmpeg containing the whisper audio filter.")
    return model


def _recognize(pcm: bytes, language: str, model: Path, cancel: Event | None) -> dict:
    data = array("h", pcm)
    if len(data) < 1600 or max(map(abs, data), default=0) < 180:
        raise VoiceError("No audible speech. Check your input and try again.")
    if len(data) > 30 * 16000:
        raise VoiceError("Please use a speech clip of at most 30 seconds.")
    graph = (f"whisper=model={model.name}:language={language}:use_gpu=0:"
             "queue=30:destination=-:format=json")
    output = _run(_ffmpeg() + ["-filter_threads", str(min(6, os.cpu_count() or 2)),
                               "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0",
                               "-af", graph, "-f", "null", os.devnull],
                  pcm, cwd=model.parent, timeout=120, cancel=cancel)
    try:
        segments = [json.loads(line) for line in output.decode("utf-8").splitlines() if line]
        text = " ".join(section["text"].strip() for section in segments).strip()
    except (KeyError, ValueError, UnicodeError) as exc:
        raise VoiceError("Whisper returned an unreadable result.") from exc
    if not text or re.fullmatch(r"[\s.,!?]*|\[.*\]|\(.*\)", text, re.DOTALL):
        raise VoiceError("No spoken words detected. Please try again.")
    detected = segments[0].get("language")
    if language == "auto" and detected and detected not in LANGUAGES:
        raise VoiceError(f"Whisper detected an unsupported language ({detected}). "
                         "Choose the spoken language and try again.")
    return {"text": text, "language": (detected or detect_language(text))
            if language == "auto" else language, "engine": "whisper.cpp",
            "model": model.name, "review_required": True}


def transcribe(audio_path, language="auto", *, cancel: Event | None = None) -> dict:
    language = _language(language)
    model = _recognizer()
    pcm = _decode(audio_path, rate=16000, seconds=31, cancel=cancel)
    return _recognize(pcm, language, model, cancel)


def record_and_transcribe(seconds=5, language="auto", cancel: Event | None = None,
                          *, on_captured: Callable[[], None] | None = None) -> dict:
    """Explicit, one-shot microphone capture. No recording is written to disk."""
    if cancel and cancel.is_set():
        raise VoiceError("Recording cancelled.")
    if sys.platform != "win32":
        raise VoiceError("Live microphone capture requires Windows.")
    if not 0.5 <= float(seconds) <= 30:
        raise VoiceError("Recording time must be between 0.5 and 30 seconds.")
    language = _language(language)
    model = _recognizer()
    from .voice_support.microphone import capture
    try:
        pcm = capture(float(seconds), cancel or Event())
    except OSError as exc:
        raise VoiceError(str(exc)) from exc
    if on_captured:
        on_captured()
    return _recognize(pcm, language, model, cancel)
