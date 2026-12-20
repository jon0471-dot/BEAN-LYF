//! No command interpreter, PATH lookup, listening socket, prompt arguments, or unbounded output.
use crate::{checkpoint, Result};
use std::{
    io::{Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        atomic::AtomicBool,
        mpsc::{sync_channel, RecvTimeoutError},
    },
    thread,
    time::{Duration, Instant},
};

struct Running(Child);
impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub(crate) fn command(exe: &Path) -> Command {
    let mut command = Command::new(exe);
    command.env_clear();
    for key in [
        "SystemRoot",
        "WINDIR",
        "TEMP",
        "TMP",
        "LOCALAPPDATA",
        "USERPROFILE",
    ] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    if let Some(dir) = exe.parent() {
        command.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    command
}

pub(crate) enum Input {
    Empty,
    Pcm(Vec<u8>),
    Prompt(String),
}

pub(crate) fn run(
    mut command: Command,
    input: Input,
    cancel: &AtomicBool,
    timeout: u64,
    mut consume: impl FnMut(&[u8]) -> Result<()>,
) -> Result<()> {
    checkpoint(cancel)?;
    let started = Instant::now();
    #[cfg(windows)]
    let pipe = if matches!(input, Input::Prompt(_)) {
        let (pipe, name) = prompt_pipe::create()?;
        command.arg("-f").arg(name);
        Some(pipe)
    } else {
        None
    };
    #[cfg(not(windows))]
    if matches!(input, Input::Prompt(_)) {
        return Err("The pinned completion runtime requires Windows".into());
    }
    let stdin = if matches!(input, Input::Pcm(_)) {
        Stdio::piped()
    } else {
        Stdio::null()
    };
    let child = command
        .stdin(stdin)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not start the pinned native runtime")?;
    let mut child = Running(child);
    let mut stdout = child.0.stdout.take().ok_or("No runtime output stream")?;
    let (tx, rx) = sync_channel(8);
    thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            let data = match stdout.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => Ok(buf[..n].to_vec()),
                Err(_) => Err("Local runtime output stream failed"),
            };
            let failed = data.is_err();
            if tx.send(data).is_err() || failed {
                break;
            }
        }
    });
    let writer = match input {
        Input::Empty => None,
        Input::Pcm(data) => {
            let mut stdin = child.0.stdin.take().ok_or("No audio input stream")?;
            Some(thread::spawn(move || stdin.write_all(&data)))
        }
        Input::Prompt(prompt) => {
            #[cfg(windows)]
            prompt_pipe::send(
                pipe.ok_or("Missing prompt pipe")?,
                child.0.id(),
                &prompt,
                cancel,
            )?;
            #[cfg(not(windows))]
            let _ = prompt;
            None
        }
    };
    let mut total = 0;
    let mut eof = false;
    loop {
        checkpoint(cancel)?;
        if started.elapsed().as_secs() >= timeout {
            return Err("Native runtime timed out".into());
        }
        if eof {
            if let Some(status) = child
                .0
                .try_wait()
                .map_err(|_| "Cannot poll local runtime")?
            {
                if !status.success() {
                    return Err(format!("Native runtime exited with {status}. Check the model, drivers and available memory."));
                }
                break;
            }
            thread::sleep(Duration::from_millis(15));
        } else {
            match rx.recv_timeout(Duration::from_millis(25)) {
                Ok(bytes) => {
                    let bytes = bytes?;
                    total += bytes.len();
                    if total > 1024 * 1024 {
                        return Err("Native runtime exceeded its output limit".into());
                    }
                    consume(&bytes)?;
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => eof = true,
            }
        }
    }
    if let Some(writer) = writer {
        writer
            .join()
            .map_err(|_| "Audio stream interrupted")?
            .map_err(|_| "Audio write failed")?;
    }
    checkpoint(cancel)
}

#[cfg(windows)]
mod prompt_pipe {
    use super::*;
    use std::{
        fs::File,
        os::windows::io::{AsRawHandle, FromRawHandle},
    };
    use windows_sys::Win32::{
        Foundation::{
            GetLastError, ERROR_PIPE_CONNECTED, ERROR_PIPE_LISTENING, INVALID_HANDLE_VALUE,
        },
        Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_OUTBOUND},
        System::Pipes::{
            ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, PIPE_NOWAIT,
            PIPE_REJECT_REMOTE_CLIENTS,
        },
    };

    pub fn create() -> Result<(File, String)> {
        let name = format!(r"\\.\pipe\bean-{}", uuid::Uuid::new_v4());
        let utf16: Vec<_> = name.encode_utf16().chain(Some(0)).collect();
        // SAFETY: utf16 is NUL terminated. The returned handle is owned by exactly one File.
        unsafe {
            let pipe = CreateNamedPipeW(
                utf16.as_ptr(),
                PIPE_ACCESS_OUTBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE,
                PIPE_NOWAIT | PIPE_REJECT_REMOTE_CLIENTS,
                1,
                65536,
                0,
                0,
                std::ptr::null(),
            );
            if pipe == INVALID_HANDLE_VALUE {
                return Err("Could not open private prompt pipe".into());
            }
            Ok((File::from_raw_handle(pipe), name))
        }
    }

    pub fn send(mut pipe: File, pid: u32, prompt: &str, cancel: &AtomicBool) -> Result<()> {
        let started = Instant::now();
        let handle = pipe.as_raw_handle();
        let mut client = 0;
        // SAFETY: File owns this non-blocking handle, and client is writable during the call.
        unsafe {
            loop {
                checkpoint(cancel)?;
                if started.elapsed() >= Duration::from_secs(12) {
                    return Err("Prompt pipe timed out".into());
                }
                if ConnectNamedPipe(handle, std::ptr::null_mut()) != 0 {
                    break;
                }
                match GetLastError() {
                    ERROR_PIPE_CONNECTED => break,
                    ERROR_PIPE_LISTENING => thread::sleep(Duration::from_millis(8)),
                    _ => return Err("Could not connect private prompt pipe".into()),
                }
            }
            if GetNamedPipeClientProcessId(handle, &mut client) == 0 || pid != client {
                return Err("Unexpected prompt reader".into());
            }
        }
        pipe.write_all(prompt.as_bytes())
            .map_err(|_| "Could not submit private prompt".into())
    }
}
