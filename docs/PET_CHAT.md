# Chat and voice for individual pets

Open **Pet Manager**, select a pet and choose **Chat**. In the header, use the sliders button for assistant, language, memory and speech settings. **Save settings** applies to this pet. Its greeting, personality, preferred topics and instructions come from Pet Studio. The assistant can follow conversational preferences but cannot run desktop commands.

## Talking to your pet

- Type a message and press **Enter**. Use **Shift+Enter** for a new line. Replies appear as the model generates text.
- **Stop** or **Escape** interrupts the current turn. A stopped generation leaves the question available for retry. Stopping speech after a completed reply keeps the text. If microphone permission is still pending, Stop ends that request in the app and discards any later grant, even if the operating system prompt stays open.
- **Copy** copies one reply. With eSpeak NG installed, **Read** plays a reply in the selected voice.
- Turn on **Voice** for spoken replies. **Talk** starts microphone capture for a single turn. **Finish** ends capture early. Transcription runs locally. Send or clear any existing draft before recording.
- Under **After Talk**, **Review except English** normally sends English turns immediately and holds other transcripts for review. Automatic language uses the recognizer’s language detection. A mix of English and supported Indic scripts also prompts review. Choose **Always review** to check every recording. **Send immediately** still pauses for incompatible scripts, missing or overlong text and conflicting gesture suggestions. This choice belongs to the current pet.
- Review the text in the message box, edit it and use **Send** or **Enter**. **Discard** removes a draft and lets you record again. No draft goes to the assistant or the saved conversation before you send it. A transcript over 2,000 characters always requires editing.
- Listening ends after a pause of about 0.9 seconds, ten seconds without speech, or 30 seconds total. Hiding the chat window stops the current voice turn. The microphone closes before transcription and playback. Each additional voice turn needs a new tap. Background sounds and long pauses can change the result.
- Choose **Automatic**, English, Hindi, Kannada, Malayalam, Tamil or Telugu. Automatic speech synthesis switches by writing system. Recognition accuracy varies, especially for non-English speech.
- Standard, F3 and M3 are local eSpeak NG voice variants. Speed uses words per minute from 100 to 280. Pitch is the eSpeak setting from 10 to 90. The animated vector face follows the phoneme timings of the actual audio. Imported images use the speaking state without articulated mouth tracking.

## Review a suggested gesture

In the floating pet’s **Talk** mode, a short recording can produce a second, optional suggestion. For example, you might see **Use “கை அசை” · Wave**. The message box shows the original transcript if one was available. Select the suggestion to copy it into the draft. **Restore transcript** reverses that choice before you edit. You can also pick a gesture manually or discard the recording. Only **Send** or **Enter** submits a correction.

With local eSpeak NG installed, the app compares the sound of short speech against synthesized examples of seven gestures in English, Tamil, Hindi and a limited set of Tanglish phrases. It can offer a correction even when Whisper finds no words. It skips uncertain matches. The in-memory reference cache holds only synthetic features. Microphone tests, provisional transcripts and wake listening skip this comparison.

## Test a microphone or preview the voice

Open the sliders in the chat header. These checks work independently of the pet's chat model and leave your message draft alone.

1. Choose a language, voice, speed and pitch. Use **Preview voice** to hear a short local greeting with these settings. Automatic uses an English sample. Playback requires eSpeak NG. A finished preview means playback ended, without confirming the speaker was audible.
2. **Test mic** requests the microphone for one turn. Say a short phrase and pause, or select **Finish**. The meter shows the input level. When Whisper is configured, its local transcript appears only in this panel. With no Whisper model the test measures input and skips transcription.
3. **Clear result** erases the displayed sample. Another test or closing settings also clears it. Test audio and text stay out of chat, even with **Send immediately** and **Save on device**. Nothing is saved to this pet until you choose **Save settings**.
4. **Stop**, **Escape**, hiding the window or closing chat cancels a running check. If the input disconnects, mutes mid-sentence or stops producing audio, check the selected Windows device before retrying.

## Memory and privacy

| Setting | Previous turns available to the model | What happens on close |
| --- | --- | --- |
| Until closed (default) | Up to four recent turns in this chat | This session is discarded |
| Each turn alone | None | This session is discarded |
| Save on device | Up to six recent saved turns belonging to this pet | Completed pairs remain in the profile database |

A byte budget limits how much prior text fits. Turn on **Save on device** before starting a chat you want to keep. Changing memory modes ends the current session. Earlier private messages are never added retroactively. Switching back to a private mode leaves any previously saved history in place.

Use **Earlier messages** to page through saved exchanges. **Clear chat…** followed by **Clear permanently** removes both the current conversation and this pet’s saved messages, including any hidden by the current memory mode. When both Windows panels are open, the other panel receives a pet-specific clear signal without any chat content. Archiving keeps history. Deleting a pet removes its exchanges with the profile in one SQLite transaction. Existing backup snapshots can still contain older messages.

The app stores one question and reply per row in `pet_turns`. The foreign key uses `ON DELETE CASCADE` against `companions.id`. Saving checks the profile revision before and after generation and rejects stale updates. The separate general-purpose assistant history is unchanged. Audio buffers do not enter the conversation table.

## Local requirements

See [native models and setup](NATIVE_MODELS.md) for files, placement, memory requirements and model limitations. RIISHE handles general chat. GIFTZ provides code assistance on the compatible compact model. The selector checks local configuration and the runtime verifies artifacts before inference. The GANZII audio route uses Whisper through FFmpeg for recognition and eSpeak NG on Windows for speech. Without the relevant weights or runtimes, the affected controls are disabled. You can still view, copy and clear saved messages offline.

## Verification

From `app`, run `node --test tests/pet-chat.test.mjs tests/native-controls.test.mjs` for UI interaction, activity detection wiring, cancellation and speech timing fixtures. From `app/src-tauri`, run `cargo test --locked -p bean-lyf-desktop --lib pet_chat::` for SQLite isolation, session memory and cancellation.

On Windows with the pinned files installed, add `-- --include-ignored --test-threads=1` to that Rust command to exercise local Qwen generation through a Tauri channel, a temporary database, timed speech and confirmed clearing. Run `cargo test --locked -p bean-models speech:: -- --include-ignored --test-threads=1` to check the installed speech variants and timings. Neither command needs a live microphone or uses the owner's chat database.

For the full WebView2 audio test, build the UI and run the following in `app/src-tauri` with all local speech and chat files configured.

```powershell
cargo test --locked -p bean-lyf-desktop --lib --features tauri/custom-protocol windows_audio_round_trip -- --ignored --test-threads=1 --nocapture
```

It sends a synthetic English greeting through a MediaStream, the production audio worklet, pause detection, Whisper, local chat and timed eSpeak playback. The same test checks the mic meter, test transcription and a Tamil voice preview. It checks for non-silent samples, ended tracks, closed contexts and a single real exchange in the temporary database. The WebView2 output is muted and no physical microphone is opened.

The same test sends Tamil and Hindi recordings through the capture path. It requires a correct draft or matching correction, checks that each action waits for Send, verifies a single wave or jump, then interrupts the spoken response. To test the acoustic matcher separately with different synthetic voices, speeds, pitches and unrelated speech, run `cargo test --locked -p bean-models --test gesture_suggestions -- --ignored --nocapture`. These tests do not establish human-speaker accuracy.
