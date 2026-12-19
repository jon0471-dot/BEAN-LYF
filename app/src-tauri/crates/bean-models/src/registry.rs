use crate::{checkpoint, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::Read,
    path::{Component, Path, PathBuf},
    sync::{atomic::AtomicBool, Arc, Mutex, MutexGuard},
};

#[derive(Clone, Copy)]
pub(crate) struct Pin {
    pub id: &'static str,
    pub version: &'static str,
    pub hash: &'static str,
    pub bytes: u64,
}

const COMPACT: Pin = Pin {
    id: "qwen25-1.5b-instruct-q4km",
    version: "91cad51170dc346986eccefdc2dd33a9da36ead9",
    hash: "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
    bytes: 1_117_320_736,
};
const ORIGINAL: Pin = Pin {
    id: "riishe-qwen35-9b-q4km",
    version: "5032137e231885dbd88e43b118c87b804b461a61",
    hash: "ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93",
    bytes: 0, // The existing immutable lock specifies SHA-256 and a rounded 5.78 GB.
};
const SD: Pin = Pin {
    id: "laxii-sd15-ema-fp16",
    version: "9cfd069101959ca3828bf9c04a4419870832b74f",
    hash: "e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916",
    bytes: 2_132_696_762,
};
const TINY: Pin = Pin {
    id: "whisper-tiny-multilingual",
    version: "ggml-tiny",
    hash: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    bytes: 77_691_713,
};
const TURBO: Pin = Pin {
    id: "whisper-large-v3-turbo-q5_0",
    version: "ggml-large-v3-turbo-q5_0",
    hash: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    bytes: 574_041_195,
};
const LLAMA: Pin = Pin {
    id: "llama-completion.exe",
    version: "b13171",
    hash: "5750969b086164cf113b770de580ace1e41d00f07c3477bf87ffa93b40752da4",
    bytes: 10240,
};
const SD_CLI: Pin = Pin {
    id: "sd-cli.exe",
    version: "25168e5e7ed004ebe3de90a877b0b1bd98217a91",
    hash: "58e73236ae2eb047349a0dcce3cef3562ce442321dbca7d058e3609e2f150ff8",
    bytes: 1_984_000,
};
const FFMPEG: Pin = Pin {
    id: "ffmpeg.exe",
    version: "9.1-full_build",
    hash: "3ab4a9c404504ebff6662d6a48661db952f88ee7fb7d5949a711cad7a763b2cf",
    bytes: 231_078_400,
};
const ESPEAK: Pin = Pin {
    id: "espeak-ng.dll",
    version: "espeakng-loader",
    hash: "646d387acbc7ac2aa45e3625aa00a6835ae5d446ff8b0748298c3900b4dde258",
    bytes: 419_328,
};

#[derive(Clone)]
pub(crate) struct Artifact {
    pub path: PathBuf,
    pub pin: Pin,
}

pub(crate) fn check_path(path: &Path) -> Result<()> {
    if !path.is_absolute()
        || path
            .components()
            .any(|p| matches!(p, Component::ParentDir | Component::CurDir))
    {
        return Err("Expected an absolute local path without traversal".into());
    }
    #[cfg(windows)]
    if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)))
    {
        return Err("Network and device paths are disabled".into());
    }
    for component in path.ancestors() {
        let meta = match fs::symlink_metadata(component) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return Err("Local path is inaccessible".into()),
        };
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err("Reparse points are disabled in model and artwork paths".into());
            }
        }
        if meta.is_symlink() {
            return Err("Symbolic links are disabled in model and artwork paths".into());
        }
    }
    Ok(())
}

pub(crate) fn lock_and_hash(path: &Path, cancel: &AtomicBool) -> Result<(File, String)> {
    check_path(path)?;
    if !path.is_file() {
        return Err("A required local file is missing".into());
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Hold a read-only share through completion so bytes cannot be swapped after hashing.
        options.share_mode(1);
    }
    let mut file = options
        .open(path)
        .map_err(|_| "Could not open a locked local file")?;
    let mut digest = Sha256::new();
    let length = file.metadata().map_err(|_| "Cannot check file size")?.len();
    let mut buffer = vec![0u8; length.clamp(1, 1024 * 1024) as usize];
    loop {
        checkpoint(cancel)?;
        let n = file
            .read(&mut buffer)
            .map_err(|_| "Local checksum read failed")?;
        if n == 0 {
            break;
        }
        digest.update(&buffer[..n]);
    }
    Ok((file, format!("{:x}", digest.finalize())))
}

fn lock_file(path: &Path, hash: &str, cancel: &AtomicBool) -> Result<File> {
    let (file, actual) = lock_and_hash(path, cancel)?;
    if actual != hash {
        return Err("SHA-256 differs from the approved local version".into());
    }
    Ok(file)
}

impl Artifact {
    fn new(path: PathBuf, pin: Pin) -> Self {
        Self { path, pin }
    }

    pub fn present(&self) -> bool {
        check_path(&self.path).is_ok()
            && self.path.metadata().is_ok_and(|m| {
                m.is_file()
                    && if self.pin.bytes == 0 {
                        (5_775_000_000..5_785_000_000).contains(&m.len())
                    } else {
                        m.len() == self.pin.bytes
                    }
            })
    }

    pub fn verify(&self, cancel: &AtomicBool) -> Result<Vec<File>> {
        checkpoint(cancel)?;
        if !self.present() {
            return Err(format!("Missing or invalid local file for {}", self.pin.id));
        }
        let mut locked = vec![lock_file(&self.path, self.pin.hash, cancel)
            .map_err(|e| format!("{}: {e}", self.pin.id))?];
        let libraries = match self.pin.id {
            "llama-completion.exe" => include_str!("../llama.sha256"),
            "sd-cli.exe" => include_str!("../sd.sha256"),
            _ => return Ok(locked),
        };
        let root = self.path.parent().ok_or("Invalid runtime location")?;
        for line in libraries.lines() {
            let (hash, name) = line.split_once("  ").ok_or("Invalid library lock")?;
            locked.push(
                lock_file(&root.join(name), hash, cancel).map_err(|e| format!("{name}: {e}"))?,
            );
        }
        for entry in fs::read_dir(root).map_err(|_| "Cannot list runtime libraries")? {
            let name = entry.map_err(|_| "Invalid library entry")?.file_name();
            let name = name.to_string_lossy();
            if name.to_ascii_lowercase().ends_with(".dll")
                && !libraries
                    .lines()
                    .any(|line| line.ends_with(&format!("  {name}")))
            {
                return Err("Unexpected DLL in native runtime directory".into());
            }
        }
        Ok(locked)
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Route {
    pub id: &'static str,
    pub model_id: &'static str,
    pub available: bool,
    pub operational: bool,
    pub reason: String,
    pub tool_available: bool,
}

#[derive(Clone)]
pub struct Registry {
    pub(crate) ai_dir: PathBuf,
    pub(crate) qwen: Artifact,
    pub(crate) llama: Artifact,
    pub(crate) sd: Artifact,
    pub(crate) sd_cli: Artifact,
    pub(crate) whisper: Artifact,
    pub(crate) ffmpeg: Artifact,
    pub(crate) espeak: Artifact,
    pub(crate) low_memory: bool,
    verified: Arc<Mutex<Vec<&'static str>>>,
}

fn configured(key: &str, default: PathBuf) -> PathBuf {
    env::var_os(key).map(PathBuf::from).unwrap_or(default)
}

impl Registry {
    /// Environment overrides are read once at startup and are never accepted from IPC.
    pub fn discover(ai_dir: &Path) -> Self {
        let models = ai_dir.join("models");
        let runtime = ai_dir.join("runtime");
        let original = models.join(ORIGINAL.id).join("Qwen3.5-9B-Q4_K_M.gguf");
        let qwen = configured(
            "BEAN_QWEN",
            if original.is_file() {
                original
            } else {
                models.join("qwen.gguf")
            },
        );
        let qwen_pin = if qwen.ends_with("Qwen3.5-9B-Q4_K_M.gguf") {
            ORIGINAL
        } else {
            COMPACT
        };
        let whisper = configured("BEAN_WHISPER_MODEL", models.join("ggml-tiny.bin"));
        let whisper_pin = if whisper.ends_with("ggml-large-v3-turbo-q5_0.bin") {
            TURBO
        } else {
            TINY
        };
        Self {
            ai_dir: ai_dir.to_owned(),
            qwen: Artifact::new(qwen, qwen_pin),
            llama: Artifact::new(
                configured("BEAN_LLAMA", runtime.join("llama").join(LLAMA.id)),
                LLAMA,
            ),
            sd: Artifact::new(
                configured("BEAN_SD_MODEL", models.join("sd15.safetensors")),
                SD,
            ),
            sd_cli: Artifact::new(
                configured("BEAN_SD_CLI", runtime.join("sd").join(SD_CLI.id)),
                SD_CLI,
            ),
            whisper: Artifact::new(whisper, whisper_pin),
            ffmpeg: Artifact::new(
                configured("BEAN_FFMPEG", runtime.join("ffmpeg").join(FFMPEG.id)),
                FFMPEG,
            ),
            espeak: Artifact::new(
                configured("BEAN_ESPEAK", runtime.join("espeak").join(ESPEAK.id)),
                ESPEAK,
            ),
            low_memory: env::var_os("BEAN_LOW_MEMORY").is_some_and(|value| value == "1"),
            verified: Arc::default(),
        }
    }

    pub fn speech_available(&self) -> bool {
        cfg!(windows)
            && self.espeak.present()
            && self
                .espeak
                .path
                .parent()
                .is_some_and(|p| p.join("espeak-ng-data").is_dir())
    }

    pub fn status(&self) -> Vec<Route> {
        let text = self.qwen.present() && self.llama.present();
        let image = self.sd.present() && self.sd_cli.present();
        let video = self.ffmpeg.present();
        let whisper = video && self.whisper.present();
        let verified = self.verified.lock().unwrap_or_else(|e| e.into_inner());
        [
            (
                "RIISHE",
                self.qwen.pin.id,
                text,
                false,
                "Install the pinned Qwen model and llama-completion runtime.",
            ),
            (
                "LAXII",
                self.sd.pin.id,
                image,
                false,
                "Install the pinned Stable Diffusion 1.5 checkpoint and sd-cli.",
            ),
            (
                "JAZMII",
                "",
                false,
                video,
                "No video generation model. Motion export uses FFmpeg only.",
            ),
            (
                "NIIKI",
                "",
                false,
                true,
                "No 3D model. Relief mesh export uses image luminance only.",
            ),
            (
                "GIFTZ",
                COMPACT.id,
                text && self.qwen.pin.id == COMPACT.id,
                false,
                "Code assistance needs the shared compact Qwen profile.",
            ),
            (
                "GANZII",
                self.whisper.pin.id,
                whisper,
                self.speech_available(),
                "Install the pinned Whisper model and FFmpeg with whisper support.",
            ),
        ]
        .into_iter()
        .map(|(id, model_id, available, tool_available, missing)| {
            let operational = available && verified.contains(&id);
            let reason = if operational {
                "Successful local inference in this session."
            } else if available {
                "Local files detected. Hash verification and inference are pending."
            } else {
                missing
            };
            Route {
                id,
                model_id,
                available,
                operational,
                reason: reason.into(),
                tool_available,
            }
        })
        .collect()
    }

    pub(crate) fn proof(&self, id: &'static str, success: bool) {
        let mut verified = self.verified.lock().unwrap_or_else(|e| e.into_inner());
        verified.retain(|s| *s != id);
        if success {
            verified.push(id);
        }
    }

    pub(crate) fn is_compact(&self) -> bool {
        self.qwen.pin.id == COMPACT.id
    }
}

/// The desktop can schedule many small operations but only one large model at a time.
pub(crate) fn reserve(bytes: u64, cancel: &AtomicBool) -> Result<MutexGuard<'static, ()>> {
    static SLOT: Mutex<()> = Mutex::new(());
    checkpoint(cancel)?;
    let slot = SLOT
        .try_lock()
        .map_err(|_| "A local model is already running")?;
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut status = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        // SAFETY: dwLength is initialized to the size of the writable, live structure.
        if unsafe { GlobalMemoryStatusEx(&mut status) } != 0 && status.ullAvailPhys < bytes {
            return Err(format!(
                "Insufficient free RAM. This task needs at least {} MiB",
                bytes / 1048576
            ));
        }
    }
    #[cfg(not(windows))]
    let _ = bytes;
    Ok(slot)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_digest_stopped_and_modified_files() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("weights");
        fs::write(&path, b"abc").unwrap();
        let data = Artifact::new(
            path.clone(),
            Pin {
                id: "test",
                version: "1",
                hash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
                bytes: 3,
            },
        );
        assert!(data.verify(&AtomicBool::new(true)).is_err());
        let keep_open = data.verify(&AtomicBool::new(false)).unwrap();
        #[cfg(windows)]
        assert!(fs::write(&path, b"abd").is_err());
        drop(keep_open);
        fs::write(&path, b"abd").unwrap();
        assert!(data.present());
        assert!(data
            .verify(&AtomicBool::new(false))
            .unwrap_err()
            .contains("SHA-256"));
        fs::write(&path, b"changed length").unwrap();
        assert!(!data.present());
        assert!(check_path(&tmp.path().join("../other")).is_err());
        assert!(check_path(Path::new("relative.exe")).is_err());
    }

    #[test]
    fn tools_never_advertise_neural_inference() {
        let tmp = tempfile::tempdir().unwrap();
        let registry = Registry::discover(tmp.path());
        let routes = registry.status();
        assert_eq!(routes.len(), 6);
        assert!(routes.iter().all(|r| !r.operational));
        assert!(routes
            .iter()
            .filter(|r| matches!(r.id, "JAZMII" | "NIIKI"))
            .all(|r| !r.available));
        assert!(routes.iter().any(|r| r.id == "GANZII"));
        let stop = AtomicBool::new(true);
        assert!(registry
            .complete("NIIKI", "", "hello", &stop, |_| {})
            .unwrap_err()
            .contains("does not accept"));
        assert!(registry
            .complete("RIISHE", "", "hello", &stop, |_| {})
            .is_err());
        assert!(registry.synthesize("hi", "en", &stop).is_err());
        assert!(registry.transcribe(&[], "en", &stop).is_err());
    }
    #[test]
    fn scheduler_fails_fast_when_busy_or_cancelled() {
        let stop = AtomicBool::new(false);
        let _slot = reserve(1, &stop).unwrap();
        assert!(reserve(1, &stop).is_err());
        assert!(reserve(1, &AtomicBool::new(true))
            .unwrap_err()
            .contains("Stopped"));
    }
}
