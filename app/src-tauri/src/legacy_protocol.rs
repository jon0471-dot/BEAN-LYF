//! Compatibility fixtures for the historical framed worker. Test builds only.
use super::AI_ALLOWED_METHODS;
use std::{
    fs,
    io::{Read, Write},
    path::Path,
    process::{Child, ChildStdin},
    sync::mpsc,
    time::Duration,
};
const AI_MAX_LINE: u64 = 65536;
struct AiChild {
    child: Child,
    input: Option<ChildStdin>,
    output: mpsc::Receiver<Vec<u8>>,
    first_response: bool,
}

impl AiChild {
    fn is_running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
}

fn discard_exited_worker(worker: &mut Option<AiChild>) -> bool {
    let exited = worker.as_mut().is_some_and(|current| !current.is_running());
    if exited {
        worker.take();
    }
    exited
}

fn ensure_worker<F>(worker: &mut Option<AiChild>, launch: F) -> Result<&mut AiChild, String>
where
    F: FnOnce() -> Result<AiChild, String>,
{
    discard_exited_worker(worker);
    if worker.is_none() {
        *worker = Some(launch()?);
    }
    worker
        .as_mut()
        .ok_or_else(|| "Local RIISHE worker could not be started".to_string())
}

fn exchange_worker_request(
    current: &mut AiChild,
    id: &str,
    encoded: &[u8],
) -> Result<serde_json::Value, String> {
    let input = current
        .input
        .as_mut()
        .ok_or_else(|| "Worker input closed".to_string())?;
    input
        .write_all(encoded)
        .and_then(|_| input.write_all(b"\n"))
        .and_then(|_| input.flush())
        .map_err(|_| "Worker disconnected".to_string())?;

    let wait = if current.first_response {
        Duration::from_secs(120)
    } else {
        Duration::from_secs(15)
    };
    let line = current
        .output
        .recv_timeout(wait)
        .map_err(|_| "Worker timed out or disconnected".to_string())?;
    current.first_response = false;
    parse_worker_response(&line, id)
}

fn exchange_worker_slot(
    worker: &mut Option<AiChild>,
    id: &str,
    encoded: &[u8],
) -> Result<serde_json::Value, String> {
    let result = match worker.as_mut() {
        Some(current) => exchange_worker_request(current, id, encoded),
        None => return Err("Local RIISHE worker is not installed".to_string()),
    };
    if result.is_err() {
        worker.take();
    }
    result
}

fn parse_worker_response(line: &[u8], expected_id: &str) -> Result<serde_json::Value, String> {
    if line.len() as u64 > AI_MAX_LINE || line.last() != Some(&b'\n') {
        return Err("Worker protocol limit or disconnect".to_string());
    }
    let reply: serde_json::Value =
        serde_json::from_slice(line).map_err(|_| "Worker response was invalid".to_string())?;
    if reply.get("id").and_then(|value| value.as_str()) != Some(expected_id) {
        return Err("Worker response ID mismatch".to_string());
    }
    reply
        .get("result")
        .cloned()
        .ok_or_else(|| "Worker response missing result".to_string())
}

fn copy_bounded_stderr<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    maximum_bytes: u64,
) -> u64 {
    let mut buffer = [0_u8; 8192];
    let mut written = 0_u64;
    let mut writer_open = true;

    loop {
        let read = match reader.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(read) => read,
        };
        if !writer_open || written >= maximum_bytes {
            continue;
        }
        let count = read.min((maximum_bytes - written) as usize);
        if count == 0 {
            continue;
        }
        if writer.write_all(&buffer[..count]).is_ok() {
            written += count as u64;
        } else {
            // Keep draining the child's pipe even when the log file becomes unwritable.
            writer_open = false;
        }
    }

    if writer_open {
        let _ = writer.flush();
    }
    written
}

fn open_worker_stderr_log(path: &Path) -> Option<fs::File> {
    // Never open a pre-existing path with truncate: a symlink can be swapped in
    // after symlink_metadata and before open. Remove only the directory entry,
    // then use create_new so the final open itself refuses symlinks and races.
    match fs::symlink_metadata(path) {
        Ok(metadata) if !metadata.file_type().is_file() => return None,
        Ok(_) => fs::remove_file(path).ok()?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return None,
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .ok()
}

impl Drop for AiChild {
    fn drop(&mut self) {
        // EOF asks Python to cancel inference and close the shared runtime.
        self.input.take();
        for _ in 0..50 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    #[test]
    fn worker_stderr_capture_is_capped_and_drains_all_input() {
        use std::io::Cursor;

        let input = vec![b'x'; 1024];
        let mut reader = Cursor::new(input.clone());
        let mut output = Vec::new();

        let written = super::copy_bounded_stderr(&mut reader, &mut output, 37);

        assert_eq!(written, 37);
        assert_eq!(output, vec![b'x'; 37]);
        assert_eq!(reader.position(), input.len() as u64);
    }

    #[test]
    fn worker_stderr_capture_keeps_draining_after_log_write_failure() {
        use std::io::Cursor;

        struct BrokenWriter;
        impl Write for BrokenWriter {
            fn write(&mut self, _buffer: &[u8]) -> std::io::Result<usize> {
                Err(std::io::Error::other("injected log write failure"))
            }

            fn flush(&mut self) -> std::io::Result<()> {
                Err(std::io::Error::other("injected log flush failure"))
            }
        }

        let input = vec![b'e'; 256];
        let mut reader = Cursor::new(input.clone());
        let mut writer = BrokenWriter;

        let written = super::copy_bounded_stderr(&mut reader, &mut writer, 128);

        assert_eq!(written, 0);
        assert_eq!(
            reader.position(),
            input.len() as u64,
            "stderr pipe must be drained even if the log file becomes unwritable"
        );
    }

    #[test]
    fn worker_stderr_log_is_truncated_on_launch_and_refuses_directory_targets() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("worker-stderr.log");
        std::fs::write(&path, b"previous unbounded log").unwrap();

        let mut log = super::open_worker_stderr_log(&path).unwrap();
        log.write_all(b"current worker").unwrap();
        drop(log);

        assert_eq!(std::fs::read(&path).unwrap(), b"current worker");
        let directory_target = root.path().join("log-directory");
        std::fs::create_dir(&directory_target).unwrap();
        assert!(super::open_worker_stderr_log(&directory_target).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn worker_stderr_log_refuses_symlinks_without_truncating_their_targets() {
        use std::os::unix::fs::symlink;

        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("outside.log");
        let link = root.path().join("worker-stderr.log");
        std::fs::write(&target, b"preserve this file").unwrap();
        symlink(&target, &link).unwrap();

        assert!(super::open_worker_stderr_log(&link).is_none());
        assert_eq!(std::fs::read(&target).unwrap(), b"preserve this file");
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
    }

    #[test]
    fn worker_response_accepts_only_framed_matching_ids_and_results() {
        let mut framed = br#"{"id":"request-1","result":{"ok":true}}"#.to_vec();
        framed.push(b'\n');
        let parsed = super::parse_worker_response(&framed, "request-1").unwrap();
        assert!(parsed["ok"].as_bool().unwrap());

        assert!(super::parse_worker_response(b"{not-json}\\n", "request-1").is_err());
        assert!(super::parse_worker_response(
            br#"{"id":"another-request","result":{}}"#,
            "request-1"
        )
        .is_err());
        assert!(super::parse_worker_response(br#"{"id":"request-1"}"#, "request-1").is_err());
        assert!(super::parse_worker_response(
            &vec![b'x'; super::AI_MAX_LINE as usize + 1],
            "request-1"
        )
        .is_err());
    }

    #[test]
    fn lazy_worker_start_retries_after_a_previous_startup_failure() {
        let mut worker = None;
        let attempts = std::cell::Cell::new(0);
        for _ in 0..2 {
            let result = super::ensure_worker(&mut worker, || {
                attempts.set(attempts.get() + 1);
                Err("injected worker startup failure".to_string())
            });
            assert!(result.is_err());
            assert!(worker.is_none());
        }
        assert_eq!(attempts.get(), 2);
    }

    #[cfg(windows)]
    fn completed_test_worker() -> super::AiChild {
        let mut child = std::process::Command::new("cmd.exe")
            .args(["/C", "exit", "0"])
            .spawn()
            .unwrap();
        child.wait().unwrap();
        let (_sender, output) = std::sync::mpsc::sync_channel(1);
        super::AiChild {
            child,
            input: None,
            output,
            first_response: false,
        }
    }

    #[cfg(windows)]
    #[test]
    fn exited_worker_is_discarded_before_next_request() {
        let mut worker = Some(completed_test_worker());

        assert!(super::discard_exited_worker(&mut worker));
        assert!(worker.is_none());
        assert!(!super::discard_exited_worker(&mut worker));
    }

    #[cfg(windows)]
    #[test]
    fn protocol_failure_retires_worker_instead_of_reusing_stale_pipes() {
        let mut worker = Some(completed_test_worker());

        let result = super::exchange_worker_slot(&mut worker, "request-1", b"{}");

        assert!(result.is_err());
        assert!(
            worker.is_none(),
            "worker must be discarded when a request cannot use its protocol pipe"
        );
    }

    #[test]
    fn tauri_worker_bridge_allows_shared_specialist_gateway_methods() {
        assert!(super::AI_ALLOWED_METHODS.contains(&"specialists.list"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"specialist.chat.start"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"chat.start"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"image.generate.start"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"image.poll"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"image.cancel"));
        assert!(super::AI_ALLOWED_METHODS.contains(&"image.close"));
        assert!(!super::AI_ALLOWED_METHODS.contains(&"shell.execute"));
    }
}
