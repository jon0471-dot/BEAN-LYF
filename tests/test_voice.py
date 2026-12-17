"""Offline integrations with genuine local engines. The microphone stays closed."""
import importlib.util
import json
import math
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
import wave
from pathlib import Path

from bean import voice
from bean.desktop import parse_desktop


PHRASES = {
    "en": "Please open the calculator on my computer.",
    "ta": "என் கணினியில் கால்குலேட்டரைத் திறக்கவும்.",
    "hi": "कृपया मेरे कंप्यूटर पर कैलकुलेटर खोलें।",
    "ml": "എന്റെ കമ്പ്യൂട്ടറിൽ കാൽക്കുലേറ്റർ തുറക്കുക.",
    "te": "నా కంప్యూటర్‌లో కాలిక్యులేటర్ తెరవండి.",
    "kn": "ನನ್ನ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಕ್ಯಾಲ್ಕುಲೇಟರ್ ತೆರೆಯಿರಿ.",
}


class VoiceTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.wav = Path(folder.name) / "speech.wav"
        self.profile = voice.make_profile("Nova", "gentle")

    def check_wave(self, result):
        with wave.open(str(self.wav), "rb") as stream:
            self.assertEqual((stream.getnchannels(), stream.getsampwidth()), (1, 2))
            self.assertGreater(stream.getnframes(), 1000)
            duration = stream.getnframes() / stream.getframerate()
            self.assertAlmostEqual(duration, result["duration"], places=5)
            self.assertEqual(len(result["envelope"]), math.ceil(duration * result["fps"]))
        self.assertGreater(max(result["envelope"]), 0.9)
        self.assertGreaterEqual(min(result["envelope"]), 0)
        self.assertLessEqual(max(result["envelope"]), 1)

    def test_script_detection(self):
        for code, text in PHRASES.items():
            with self.subTest(code=code):
                self.assertEqual(voice.detect_language(text), code)
        self.assertEqual(voice.detect_language("123", "ta-IN"), "ta")

    def test_sound_and_emotion(self):
        happy = voice.sound_effect(self.wav, self.profile, emotion="happy", duration=1.5)
        self.check_wave(happy)
        compare = self.wav.read_bytes()
        voice.sound_effect(self.wav, self.profile, emotion="sad", duration=1.5)
        self.assertNotEqual(compare, self.wav.read_bytes())

    def test_never_capture_when_cancelled_or_duration_invalid(self):
        stop = threading.Event()
        stop.set()
        with self.assertRaisesRegex(voice.VoiceError, "cancelled"):
            voice.record_and_transcribe(cancel=stop)
        with self.assertRaises(voice.VoiceError):
            voice.record_and_transcribe(seconds=900)
        with self.assertRaises(voice.VoiceError):
            voice.synthesize("", self.wav)
        self.assertFalse(self.wav.exists())

    @unittest.skipUnless(shutil.which("ffmpeg"), "requires FFmpeg")
    def test_cancel_running_audio_process(self):
        stop = threading.Event()
        timer = threading.Timer(0.25, stop.set)
        timer.start()
        try:
            with self.assertRaisesRegex(voice.VoiceError, "cancelled"):
                voice._run(voice._ffmpeg() + ["-re", "-f", "lavfi", "-i", "sine=duration=8",
                                             "-f", "null", os.devnull], cancel=stop)
        finally:
            timer.cancel()

    @unittest.skipUnless(importlib.util.find_spec("espeakng_loader"), "requires eSpeak NG")
    def test_six_real_syntheses_and_code_switch(self):
        for language, text in PHRASES.items():
            with self.subTest(language=language):
                result = voice.synthesize(text, self.wav, self.profile)
                self.assertEqual(result["languages"], [language])
                self.check_wave(result)
                self.assertLess(min(result["envelope"]), 0.1)
        switched = voice.synthesize("Hello வணக்கம் मित्र", self.wav, self.profile)
        self.assertEqual(switched["languages"], ["en", "ta", "hi"])
        self.check_wave(switched)

    @unittest.skipUnless(importlib.util.find_spec("espeakng_loader"), "requires eSpeak NG")
    def test_identity_persistence_and_emotion(self):
        text = "What can we make together today?"
        one = voice.synthesize(text, self.wav, self.profile)
        data = self.wav.read_bytes()
        profile = json.loads(json.dumps(self.profile))
        self.assertEqual(voice.make_profile("Nova", "gentle"), profile)
        two = voice.synthesize(text, self.wav, profile)
        self.assertEqual(data, self.wav.read_bytes())
        self.assertEqual(one["voice"], two["voice"])
        if shutil.which("ffmpeg"):
            measured = voice.make_profile("Lyf", reference=self.wav)
            self.assertTrue(65 <= measured["reference_pitch_hz"] <= 380)
        excited = voice.synthesize(text, self.wav, self.profile, emotion="excited")
        self.assertEqual(one["voice"], excited["voice"])
        self.assertLess(excited["duration"], one["duration"])
        self.assertNotEqual(data, self.wav.read_bytes())

    def test_real_recognition_and_silence_rejection(self):
        if not voice.capabilities()["stt"]:
            self.skipTest("requires FFmpeg with whisper and a local GGML model")
        if b" flite " not in subprocess.check_output(["ffmpeg", "-hide_banner", "-filters"]):
            self.skipTest("test utterance requires the FFmpeg flite filter")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        "flite=text='Hello there. Open my calendar for tomorrow.':voice=slt",
                        "-ar", "16000", str(self.wav)], check=True, timeout=15)
        text = voice.transcribe(self.wav, cancel=threading.Event())
        self.assertEqual(text["language"], "en")
        self.assertIn("calendar", text["text"].lower())
        self.assertIn("tomorrow", text["text"].lower())
        self.assertTrue(text["review_required"])
        with wave.open(str(self.wav), "wb") as stream:
            stream.setparams((1, 2, 16000, 0, "NONE", ""))
            stream.writeframes(bytes(64000))
        with self.assertRaisesRegex(voice.VoiceError, "audible"):
            voice.transcribe(self.wav)

    def test_spoken_intents_without_desktop_access(self):
        if not voice.capabilities()["stt"]:
            self.skipTest("requires FFmpeg with whisper and a local GGML model")
        if b" flite " not in subprocess.check_output(["ffmpeg", "-hide_banner", "-filters"]):
            self.skipTest("test utterances require the FFmpeg flite filter")
        # A different acoustic source from GANZII. Never grant or operate a desktop.
        for text, app in [("Open Calculator.", "calculator"), ("Open Notepad.", "notepad"),
                          ("Please open Paint.", "paint")]:
            with self.subTest(app=app):
                subprocess.run(["ffmpeg", "-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i",
                                f"flite=text='{text}':voice=slt", "-ar", "16000", str(self.wav)],
                               check=True, timeout=15)
                recognized = voice.transcribe(self.wav, language="en")
                self.assertTrue(recognized["review_required"])
                self.assertEqual(parse_desktop(recognized["text"]), (app, "open", ""))

    @unittest.skipUnless(os.getenv("BEAN_TEST_MIC") == "YES", "microphone requires explicit opt-in")
    def test_opt_in_spoken_command(self):
        print("Recording for five seconds. Say 'Open my calendar for tomorrow.' now.", flush=True)
        result = voice.record_and_transcribe(seconds=5, language="en")
        self.assertIn("calendar", result["text"].lower())
        self.assertIn("tomorrow", result["text"].lower())


def measure_recognition():
    """Print actual transcripts without marking inaccurate commands as successful."""
    from time import monotonic
    matches = 0
    with tempfile.TemporaryDirectory() as folder:
        profile = voice.make_profile("Nova", "gentle")
        for code, phrase in PHRASES.items():
            path = Path(folder) / f"{code}.wav"
            voice.synthesize(phrase, path, profile)
            start = monotonic()
            try:
                result = voice.transcribe(path, language=code)
                output = result["text"]
                matches += int(output == phrase)
            except voice.VoiceError as exc:
                output = f"Error: {exc}"
            print(json.dumps(dict(language=code, expected=phrase, transcript=output,
                                  seconds=round(monotonic() - start, 2)), ensure_ascii=False),
                  flush=True)
    print(f"{matches}/{len(PHRASES)} exact transcripts with {voice.capabilities()['model']}")


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--measure"]:
        measure_recognition()
    else:
        unittest.main()
