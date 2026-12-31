//! eSpeak NG's synchronous retrieval API. The pinned DLL uses process-global settings.
use super::{mouth_shape, Speech, Viseme, VoiceSettings};
use crate::{checkpoint, registry::check_path, Result};
use std::{
    cell::{Cell, RefCell},
    ffi::{c_char, c_int, c_void, CString},
    os::windows::ffi::OsStrExt,
    path::Path,
    sync::{atomic::AtomicBool, Mutex},
};
use windows_sys::Win32::{
    Foundation::{FreeLibrary, HMODULE},
    System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
};

struct Library(HMODULE);
impl Drop for Library {
    fn drop(&mut self) {
        // SAFETY: this object owns exactly one successful LoadLibraryExW reference.
        unsafe {
            FreeLibrary(self.0);
        }
    }
}
// Layout from espeak-ng/speak_lib.h. Only read the string arm of id for a
// phoneme event. Other event kinds can carry a pointer or an integer instead.
#[repr(C)]
struct Event {
    kind: c_int,
    identifier: u32,
    text_position: c_int,
    length: c_int,
    audio_ms: c_int,
    sample: c_int,
    user_data: *mut c_void,
    id: EventId,
}
#[repr(C)]
union EventId {
    name: *const c_char,
    number: c_int,
    string: [u8; 8],
}
type Callback = unsafe extern "C" fn(*const i16, c_int, *const Event) -> c_int;
type Init = unsafe extern "C" fn(c_int, c_int, *const c_char, c_int) -> c_int;
type SetCallback = unsafe extern "C" fn(Callback);
type Voice = unsafe extern "C" fn(*const c_char) -> c_int;
type Parameter = unsafe extern "C" fn(c_int, c_int, c_int) -> c_int;
type Synth = unsafe extern "C" fn(
    *const c_void,
    usize,
    u32,
    c_int,
    u32,
    u32,
    *mut u32,
    *mut c_void,
) -> c_int;
type End = unsafe extern "C" fn() -> c_int;

thread_local! {
    static OVERFLOW: Cell<bool> = const { Cell::new(false) };
    static AUDIO: RefCell<Vec<i16>> = const { RefCell::new(Vec::new()) };
    static PART_START: Cell<u32> = const { Cell::new(0) };
    static VISEMES: RefCell<Vec<Viseme>> = const { RefCell::new(Vec::new()) };
}

unsafe extern "C" fn collect(samples: *const i16, count: c_int, mut events: *const Event) -> c_int {
    if !events.is_null() {
        VISEMES.with(|cell| {
            let Ok(mut cues) = cell.try_borrow_mut() else {
                return;
            };
            // SAFETY: The synchronous API provides a zero-kind terminated list
            // valid throughout this callback. No native pointer escapes it.
            unsafe {
                while (*events).kind != 0 && cues.len() < 8192 {
                    let event = events;
                    events = events.add(1);
                    if (*event).kind != 7 || (*event).audio_ms < 0 {
                        continue;
                    }
                    let mut bytes = [0; 8];
                    let name = (&raw const (*event).id.string).cast::<u8>();
                    for (i, b) in bytes.iter_mut().enumerate() {
                        *b = name.add(i).read();
                        if *b == 0 {
                            break;
                        }
                    }
                    let ipa = std::str::from_utf8(&bytes)
                        .unwrap_or_default()
                        .trim_end_matches('\0');
                    let ms = PART_START.get() + (*event).audio_ms as u32;
                    let shape = mouth_shape(ipa);
                    if cues
                        .last()
                        .is_none_or(|last| last.ms <= ms && last.shape != shape)
                    {
                        cues.push(Viseme { ms, shape });
                    }
                }
            }
        });
    }
    if samples.is_null() || count <= 0 {
        return 0;
    }
    AUDIO.with(|cell| {
        let Ok(mut pcm) = cell.try_borrow_mut() else {
            return 1;
        };
        if pcm.len() + count as usize > 22050 * 180 {
            OVERFLOW.set(true);
            return 1;
        }
        // SAFETY: synchronous retrieval provides count initialized samples until we return.
        pcm.extend_from_slice(unsafe { std::slice::from_raw_parts(samples, count as usize) });
        0
    })
}

// espeak-ng-data is interpreted by native code. Lock it alongside the DLL and
// reject modified dictionaries, links, or additional files before initialization.
fn voice_data(data: &Path, cancel: &AtomicBool) -> Result<Vec<std::fs::File>> {
    use crate::registry::lock_and_hash;
    use sha2::{Digest, Sha256};
    const EXPECTED: &str = "4a6b1bc529edba398a802158540507690e6d173e9a7dca03114983df4694844a";
    let mut stack = vec![data.to_owned()];
    let mut entries = 0;
    let mut total = 0;
    let mut records = Vec::new();
    let mut locks = Vec::new();
    while let Some(dir) = stack.pop() {
        check_path(&dir)?;
        for item in std::fs::read_dir(dir).map_err(|_| "Missing eSpeak voice data")? {
            checkpoint(cancel)?;
            entries += 1;
            if entries > 512 {
                return Err("Unexpected eSpeak file count".into());
            }
            let item = item.map_err(|_| "Invalid voice data entry")?;
            let path = item.path();
            let ty = item.file_type().map_err(|_| "Invalid data type")?;
            if ty.is_dir() {
                stack.push(path);
                continue;
            }
            if !ty.is_file() {
                return Err("Voice data must be a regular file".into());
            }
            let size = item
                .metadata()
                .map_err(|_| "Invalid voice data file")?
                .len();
            if size > 18_373_365 - total {
                return Err("Unexpected voice data size".into());
            }
            total += size;
            let (handle, digest) = lock_and_hash(&path, cancel)?;
            locks.push(handle);
            let relative = path
                .strip_prefix(data)
                .ok()
                .and_then(|p| p.to_str())
                .ok_or("Invalid eSpeak file name")?;
            records.push(format!("{}  {digest}\n", relative.replace('\\', "/")));
        }
    }
    records.sort_unstable();
    if format!("{:x}", Sha256::digest(records.concat())) != EXPECTED {
        return Err("eSpeak NG data differs from the pinned version".into());
    }
    Ok(locks)
}

pub fn speak(
    path: &Path,
    parts: Vec<(&str, &str)>,
    settings: Option<&VoiceSettings>,
    cancel: &AtomicBool,
) -> Result<Speech> {
    speak_parts(path, parts, settings, cancel, &mut Vec::new())
}

// Allow the fixed gesture vocabulary to share one verified dictionary load.
// Each endpoint counts samples, relative to the start of the PCM payload.
pub(super) fn speak_parts(
    path: &Path,
    parts: Vec<(&str, &str)>,
    settings: Option<&VoiceSettings>,
    cancel: &AtomicBool,
    ends: &mut Vec<usize>,
) -> Result<Speech> {
    static VOICE: Mutex<()> = Mutex::new(());
    let _guard = VOICE.try_lock().map_err(|_| "Speech synthesis is busy")?;
    let parent = path.parent().ok_or("Invalid eSpeak runtime path")?;
    let data = parent.join("espeak-ng-data");
    let _voices = voice_data(&data, cancel)?;
    let dir = CString::new(parent.to_str().ok_or("Invalid eSpeak directory")?)
        .map_err(|_| "Invalid directory")?;
    let wide: Vec<_> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: the caller holds an open hash-verified DLL. Only load system dependencies.
    let module = unsafe {
        LoadLibraryExW(
            wide.as_ptr(),
            std::ptr::null_mut(),
            LOAD_LIBRARY_SEARCH_SYSTEM32,
        )
    };
    if module.is_null() {
        return Err("Cannot load eSpeak NG".into());
    }
    let library = Library(module);
    macro_rules! bind {
        ($name:literal,$ty:ty) => {{
            // SAFETY: symbol names and cdecl signatures match the pinned eSpeak NG API.
            let address = unsafe { GetProcAddress(library.0, concat!($name, "\0").as_ptr()) }
                .ok_or("Missing eSpeak entry point")?;
            unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(address) }
        }};
    }
    let initialize = bind!("espeak_Initialize", Init);
    let callback = bind!("espeak_SetSynthCallback", SetCallback);
    let voice = bind!("espeak_SetVoiceByName", Voice);
    let parameter = bind!("espeak_SetParameter", Parameter);
    let synth = bind!("espeak_Synth", Synth);
    let terminate = bind!("espeak_Terminate", End);
    // SAFETY: mode 2 retrieves samples synchronously on this thread. Every input string
    // is NUL terminated for the duration of its call. Flag 1 is UTF-8 plain text, no SSML.
    unsafe {
        // Preserve errors as return values and enable timed phoneme events in IPA.
        let rate = initialize(2, 0, dir.as_ptr(), 0x8000 | 1 | 2);
        if rate <= 0 {
            return Err("eSpeak NG could not initialize voice data".into());
        }
        OVERFLOW.set(false);
        AUDIO.with(|cell| cell.borrow_mut().clear());
        VISEMES.with(|cell| cell.borrow_mut().clear());
        callback(collect);
        let result = (|| -> Result<()> {
            for (lang, text) in parts {
                checkpoint(cancel)?;
                let name = match settings {
                    Some(v) if v.variant != "default" => format!("{lang}+{}", v.variant),
                    _ => lang.to_owned(),
                };
                let lang = CString::new(name).map_err(|_| "Invalid voice")?;
                let text = CString::new(text).map_err(|_| "Invalid speech text")?;
                if voice(lang.as_ptr()) != 0 {
                    return Err("The requested local voice is missing".into());
                }
                if let Some(v) = settings {
                    // espeak_RATE=1, espeak_PITCH=3, relative=0. Apply after
                    // each language change so timings still follow the WAV.
                    if parameter(1, v.rate.into(), 0) != 0 || parameter(3, v.pitch.into(), 0) != 0 {
                        return Err("Local voice settings could not be applied".into());
                    }
                }
                // Each espeak_Synth starts its own clock. Anchor it in the
                // combined PCM stream, avoiding accumulated rounding error.
                PART_START.set(AUDIO.with(|pcm| (pcm.borrow().len() * 1000 / 22050) as u32));
                if synth(
                    text.as_ptr().cast(),
                    text.as_bytes_with_nul().len(),
                    0,
                    1,
                    0,
                    1,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                ) != 0
                    || OVERFLOW.get()
                {
                    return Err("Speech synthesis failed or exceeded the duration limit".into());
                }
                ends.push(AUDIO.with(|pcm| pcm.borrow().len()));
            }
            checkpoint(cancel)
        })();
        terminate();
        let pcm = AUDIO.with(|cell| cell.take());
        let mut visemes = VISEMES.with(|cell| cell.take());
        result?;
        if rate != 22050 || !pcm.iter().any(|&n| n.unsigned_abs() > 100) {
            return Err("Unexpected or silent synthesis output".into());
        }
        let len = (pcm.len() * 2) as u32;
        visemes.retain(|cue| u64::from(cue.ms) * 22050 < pcm.len() as u64 * 1000);
        let mut wav = Vec::with_capacity(44 + len as usize);
        wav.extend(b"RIFF");
        wav.extend((36 + len).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend(1u16.to_le_bytes());
        wav.extend(1u16.to_le_bytes());
        wav.extend(rate.to_le_bytes());
        wav.extend((2 * rate).to_le_bytes());
        wav.extend(2u16.to_le_bytes());
        wav.extend(16u16.to_le_bytes());
        wav.extend(b"data");
        wav.extend(len.to_le_bytes());
        for sample in pcm {
            wav.extend(sample.to_le_bytes());
        }
        Ok(Speech { wav, visemes })
    }
}

#[test]
#[ignore = "requires pinned eSpeak NG DLL and voice data"]
fn installed_pet_voice_settings_affect_audio_and_timing() {
    let tmp = tempfile::tempdir().unwrap();
    let registry = crate::Registry::discover(tmp.path());
    let render = |variant: &str, rate, pitch| {
        let voice = VoiceSettings {
            variant: variant.into(),
            rate,
            pitch,
        };
        registry
            .synthesize_voice(
                "Hello, it is lovely to see you. வணக்கம்!",
                "auto",
                Some(&voice),
                &AtomicBool::new(false),
            )
            .unwrap()
    };
    let slow = render("f3", 110, 50);
    let fast = render("f3", 240, 50);
    assert!(slow.wav.len() > fast.wav.len());
    assert_ne!(fast.wav, render("m3", 240, 50).wav);
    assert_ne!(fast.wav, render("f3", 240, 75).wav);
    for clip in [slow, fast] {
        let end = clip.visemes.last().unwrap().ms as usize;
        assert!(end > 0 && end * 44100 / 1000 < clip.wav.len() - 44);
    }
}

#[test]
#[ignore = "requires pinned eSpeak NG DLL and voice data"]
fn installed_visemes_follow_audio_across_language_changes() {
    let tmp = tempfile::tempdir().unwrap();
    let registry = crate::Registry::discover(tmp.path());
    let cancel = AtomicBool::new(false);
    let first = registry
        .synthesize_timed("Bee moon. ", "en", &cancel)
        .unwrap();
    let combined = registry
        .synthesize_timed("Bee moon. नमस्ते! வணக்கம்.", "auto", &cancel)
        .unwrap();
    let duration = |s: &Speech| ((s.wav.len() - 44) * 1000 / (2 * 22050)) as u32;
    println!(
        "First {} ms, combined {} ms, cues {:?}",
        duration(&first),
        duration(&combined),
        combined.visemes
    );
    use super::MouthShape::*;
    assert_eq!(
        first
            .visemes
            .iter()
            .map(|cue| cue.shape)
            .collect::<Vec<_>>(),
        [Closed, Wide, Closed, Round, Narrow, Closed]
    );
    assert!(combined.visemes.starts_with(&first.visemes));
    assert!(combined.visemes.iter().any(|cue| cue.ms > duration(&first)));
    assert!(combined
        .visemes
        .windows(2)
        .all(|pair| pair[0].ms <= pair[1].ms && pair[0].shape != pair[1].shape));
    assert!(combined
        .visemes
        .iter()
        .all(|cue| cue.ms <= duration(&combined)));
}
