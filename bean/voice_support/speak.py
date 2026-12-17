"""Isolated eSpeak NG worker. stdin is UTF-8 JSON, stdout is a PCM WAV."""
import ctypes as c
import io
import json
import sys
import wave
from pathlib import Path

import espeakng_loader as loader


def render(request: dict) -> bytes:
    # The native synthesizer uses process-global state. Each utterance runs
    # in its own short-lived process, keeping concurrent profiles independent.
    lib = c.CDLL(loader.get_library_path())
    data = str(Path(loader.get_data_path()).parent).encode("utf-8")
    rate = lib.espeak_Initialize(2, 0, data, 0x8000)  # synchronous retrieval
    if rate <= 0:
        raise RuntimeError("eSpeak NG could not load its voice data.")
    audio = bytearray()
    limit = rate * 2 * 180

    @c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_int, c.c_void_p)
    def collect(samples, count, _events):
        if samples and count:
            audio.extend(c.string_at(samples, 2 * count))
        return int(len(audio) > limit)

    lib.espeak_SetSynthCallback(collect)
    try:
        for voice, text in request["segments"]:
            if lib.espeak_SetVoiceByName(voice.encode("ascii")):
                raise RuntimeError(f"eSpeak NG could not select {voice}.")
            for parameter, value in enumerate(request["parameters"], 1):
                if lib.espeak_SetParameter(parameter, value, 0):
                    raise RuntimeError("eSpeak NG rejected a voice setting.")
            body = text.encode("utf-8")
            # UTF-8 plain text only. Never interpret SSML, external audio or phoneme tags.
            if lib.espeak_Synth(body, c.c_size_t(len(body) + 1), 0, 1, 0, 1, None, None):
                raise RuntimeError("Speech synthesis failed.")
            if len(audio) > limit:
                raise RuntimeError("Speak a shorter message (under three minutes).")
    finally:
        lib.espeak_Terminate()
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        wav.writeframes(audio)
    return output.getvalue()


if __name__ == "__main__":
    sys.stdout.buffer.write(render(json.loads(sys.stdin.buffer.read())))
