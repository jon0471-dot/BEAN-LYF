# GANZII offline audio

The creation worker saves a stable eSpeak NG variant, pitch, inflection, speed and chime frequency with each identity. Reusing the profile gives the same baseline voice. A supplied recording can influence pitch and register from a sample of up to twelve seconds. The system does not clone the speaker. Persona and emotion adjust delivery, and a measured 30 Hz amplitude envelope drives the mouth. This provides sound-responsive animation without phoneme-level lip shapes.

English, Tamil, Hindi, Malayalam, Telugu and Kannada can be selected explicitly. Automatic text synthesis switches voices by writing system within a sentence. Romanized Indic text and other languages sharing a script are ambiguous. Speech recognition uses a separate language hint or Whisper auto-detection. The recognizer can mishear commands. **Read and correct the transcript before submitting it.** The voice module neither grants desktop permission nor dispatches actions.

## Local setup

Use the project virtual environment and the [eSpeak NG loader](https://pypi.org/project/espeakng-loader/). Recognition requires an FFmpeg build containing the whisper filter and a local multilingual whisper.cpp model. The installer verifies SHA-256 before replacing a temporary download. The [Tiny model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny.bin) is the 77.7 MB default. An optional [quantized Turbo model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-large-v3-turbo-q5_0.bin) uses 574 MB and more processing time.

```powershell
.\.venv\Scripts\python.exe bean\voice_support\install_whisper.py
# Optional alternative for this PowerShell session
.\.venv\Scripts\python.exe bean\voice_support\install_whisper.py --model turbo
$env:BEAN_WHISPER_MODEL = (Resolve-Path .\.models\ggml-large-v3-turbo-q5_0.bin).Path
```

Model downloads occur only during explicit setup. Recording starts only from the microphone command. The Windows default microphone supplies a bounded, cancellable 16 kHz mono clip. The device closes before local CPU transcription begins. Microphone audio is passed through memory, without a temporary recording. Submitted transcripts may be stored with conversation history. A voice reference is an intentional library asset and persists with the identity.

## Measured behavior on Windows

* All six eSpeak voices produced non-silent WAVs. A mixed English, Tamil and Hindi utterance switched languages. Repeating the English synthesis from a JSON-restored profile produced identical bytes. Excited delivery shortened the utterance while keeping the voice variant.
* FFmpeg Flite's independent English voice spoke three desktop commands. Whisper Tiny with the English hint gave the correct parsed intent for Calculator, Notepad and Paint. These tests exercised recognition and parsing only. They never opened applications. A separate calendar utterance worked with automatic language detection.
* The more demanding round trip used the same gentle eSpeak profile to ask for Calculator in each language, specifying the correct language for transcription. Tiny reproduced **0 of 6** complete sentences exactly. Turbo reproduced **1 of 6**, English. Both frequently mangled the requested application name in the other languages. Adding brief silence before and after shorter English, Tamil and Hindi requests did not recover any of the three commands.
* The tests used synthetic utterances from two speech engines. Microphone quality, six-language command accuracy for human speakers, natural pronunciation and continuous conversation remain unverified.

Run `.\.venv\Scripts\python.exe -X utf8 -m unittest -v tests.test_voice` to check the integrations. To inspect all six transcripts with the selected model, run `.\.venv\Scripts\python.exe -X utf8 -m tests.test_voice --measure`. The microphone test stays disabled unless the operator explicitly sets `BEAN_TEST_MIC=YES`. That test records for five seconds and checks for the words “calendar” and “tomorrow”.
