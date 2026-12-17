# Hands-free voice chat

Choose **Voice chat** in Companion and confirm **Start listening**. The application revokes desktop access and records one five-second turn at a time. It pauses the microphone during transcription and spoken replies. Stop or Esc ends the session. Losing focus also ends hands-free mode.

A familiar greeting, check-in or personal question can continue straight to a spoken reply. Try one of these phrases.

| Language | Example |
| --- | --- |
| English | How are you today? |
| Tamil | உங்கள் பெயர் என்ன? |
| Hindi | आप कैसे हैं? |
| Malayalam | സുഖമാണോ? |
| Telugu | మీరు ఎలా ఉన్నారు? |
| Kannada | ನಿಮ್ಮ ಹೆಸರೇನು? |

The default review rule is deliberately conservative. File requests, commands, compound utterances, mixed scripts, unclear speech and unfamiliar phrasing pause the loop. Review and edit the transcript in the composer before sending it. Unrecognized everyday conversation can pause for review too. Local Whisper transcription quality varies by language and speaker. See [the measured voice results](voice.md).

## Safety boundary

The microphone command and hands-free loop are separate choices. Ordinary dictation always waits for manual submission. In the opt-in loop, `classify_transcript(text, language)` in `bean/dialogue.py` checks the entire utterance against a set of short social phrases in six languages. It preserves the original text and returns a review flag and reason. The comparison tolerates case, canonical Unicode forms, repeated spaces and one final punctuation mark. It rejects extra words, unsupported language hints and embedded control characters.

A match allows only the worker's `conversation` operation. That operation independently bypasses desktop and creative task dispatch. A transcription error cannot grant permission to control an application. Conversation history and synthesized reply audio are local to the active lifeform. The user can still submit a reviewed command through the normal composer, where separate task and desktop permission checks apply.

## Verification

Run `.\.venv\Scripts\python.exe -X utf8 -m unittest -v tests.test_dialogue` from the project root. Set `BEAN_FULL_TESTS=1` for the isolated worker test. The tests need no microphone or desktop grant.

The suite exercises all supported social phrases against the task and desktop parsers, checks every enumerated desktop phrase, and feeds real FFmpeg Flite speech through Whisper. It also checks language switches, mismatched language hints, unsafe input and compound requests. The full test creates and approves a fresh character in a temporary library, asks local Qwen for a reply, and verifies the synthesized audio. It sends two commands directly to the conversation endpoint to check that no application or project operation is dispatched, even if the review gate is bypassed.
