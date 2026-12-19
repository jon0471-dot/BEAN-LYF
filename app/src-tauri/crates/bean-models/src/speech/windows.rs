//! eSpeak NG's synchronous retrieval API. The pinned DLL uses process-global settings.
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
type Callback = unsafe extern "C" fn(*const i16, c_int, *mut c_void) -> c_int;
type Init = unsafe extern "C" fn(c_int, c_int, *const c_char, c_int) -> c_int;
type SetCallback = unsafe extern "C" fn(Callback);
type Voice = unsafe extern "C" fn(*const c_char) -> c_int;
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
}

unsafe extern "C" fn collect(samples: *const i16, count: c_int, _: *mut c_void) -> c_int {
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

pub fn speak(path: &Path, parts: Vec<(&str, &str)>, cancel: &AtomicBool) -> Result<Vec<u8>> {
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
    let synth = bind!("espeak_Synth", Synth);
    let terminate = bind!("espeak_Terminate", End);
    // SAFETY: mode 2 retrieves samples synchronously on this thread. Every input string
    // is NUL terminated for the duration of its call. Flag 1 is UTF-8 plain text, no SSML.
    unsafe {
        let rate = initialize(2, 0, dir.as_ptr(), 0x8000);
        if rate <= 0 {
            return Err("eSpeak NG could not initialize voice data".into());
        }
        OVERFLOW.set(false);
        AUDIO.with(|cell| cell.borrow_mut().clear());
        callback(collect);
        let result = (|| -> Result<()> {
            for (lang, text) in parts {
                checkpoint(cancel)?;
                let lang = CString::new(lang).map_err(|_| "Invalid voice")?;
                let text = CString::new(text).map_err(|_| "Invalid speech text")?;
                if voice(lang.as_ptr()) != 0 {
                    return Err("The requested local voice is missing".into());
                }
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
            }
            checkpoint(cancel)
        })();
        terminate();
        let pcm = AUDIO.with(|cell| cell.take());
        result?;
        if rate != 22050 || !pcm.iter().any(|&n| n.unsigned_abs() > 100) {
            return Err("Unexpected or silent synthesis output".into());
        }
        let len = (pcm.len() * 2) as u32;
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
        Ok(wav)
    }
}
