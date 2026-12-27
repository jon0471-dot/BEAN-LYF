//! On-demand measurements only. Unavailable counters stay null and hardware
//! recommendations never imply that a model runtime is installed or compatible.

use crate::AppState;
use serde::Serialize;
use std::path::Path;
use tauri::{State, WebviewWindow};

const GIB: u64 = 1 << 30;
static SAMPLER: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Adapter {
    name: String,
    dedicated_bytes: u64,
    // DXGI reports this process' budget and usage on node 0 of each adapter.
    // These values are not machine-wide GPU memory usage or free VRAM.
    process_local_bytes: Option<u64>,
    process_budget_bytes: Option<u64>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct Snapshot {
    cpu_threads: Option<usize>,
    cpu_usage_percent: Option<f64>,
    ram_total_bytes: Option<u64>,
    ram_available_bytes: Option<u64>,
    disk_total_bytes: Option<u64>,
    disk_available_bytes: Option<u64>,
    adapters: Vec<Adapter>,
    low_spec: bool,
    recommendation: &'static str,
}

impl Snapshot {
    fn measure(data: &Path) -> Self {
        let mut result = Self {
            cpu_threads: std::thread::available_parallelism().ok().map(usize::from),
            ..Self::default()
        };
        #[cfg(windows)]
        native::sample(&mut result, data);
        #[cfg(not(windows))]
        let _ = data;
        result.advise();
        result
    }

    // Conservative starting points, not hard requirements or a benchmark.
    fn advise(&mut self) {
        self.low_spec = self.cpu_threads.is_none_or(|threads| threads < 4)
            || self.ram_total_bytes.is_none_or(|ram| ram < 8 * GIB)
            || self.ram_available_bytes.is_none_or(|ram| ram < 2 * GIB);
        self.recommendation = if self.disk_available_bytes.is_some_and(|free| free < GIB) {
            "Free space on the application drive before creating large files or installing models."
        } else if self.low_spec {
            "Use one small CPU model at a time. Keep the context short and close idle models."
        } else if self.cpu_usage_percent.is_some_and(|load| load >= 90.0) {
            "CPU usage is high. Wait before starting another heavy task."
        } else if self.adapters.iter().any(|gpu| {
            gpu.dedicated_bytes >= 4 * GIB
                && gpu
                    .process_budget_bytes
                    .zip(gpu.process_local_bytes)
                    .is_some_and(|(budget, used)| budget.saturating_sub(used) >= 2 * GIB)
        }) {
            "Check model and driver compatibility before GPU acceleration. Keep CPU fallback available."
        } else {
            "Start with CPU inference. Dedicated GPU memory or budget may be limited or unavailable."
        };
    }
}

#[cfg(any(windows, test))]
#[derive(Clone, Copy)]
struct Ticks {
    idle: u64,
    kernel: u64,
    user: u64,
}

#[cfg(any(windows, test))]
fn cpu_load(start: Ticks, end: Ticks) -> Option<f64> {
    // GetSystemTimes includes idle time in the kernel count.
    let total = end
        .kernel
        .checked_sub(start.kernel)?
        .checked_add(end.user.checked_sub(start.user)?)?;
    let active = total.checked_sub(end.idle.checked_sub(start.idle)?)?;
    if total == 0 {
        return None;
    }
    Some(100.0 * active as f64 / total as f64)
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::{os::windows::ffi::OsStrExt, time::Duration};
    use windows::{
        core::{Interface, PCWSTR},
        Win32::{
            Foundation::FILETIME,
            Graphics::Dxgi::*,
            Storage::FileSystem::GetDiskFreeSpaceExW,
            System::{
                SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
                Threading::GetSystemTimes,
            },
        },
    };

    fn ticks() -> Option<Ticks> {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
        let value =
            |time: FILETIME| (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
        Some(Ticks {
            idle: value(idle),
            kernel: value(kernel),
            user: value(user),
        })
    }

    fn adapters() -> Vec<Adapter> {
        let mut result = Vec::new();
        let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else {
            return result;
        };
        for index in 0..32 {
            let Ok(adapter) = (unsafe { factory.EnumAdapters1(index) }) else {
                break;
            };
            let Ok(desc) = (unsafe { adapter.GetDesc1() }) else {
                continue;
            };
            if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
                continue;
            }
            let end = desc
                .Description
                .iter()
                .position(|&unit| unit == 0)
                .unwrap_or(desc.Description.len());
            let memory = adapter.cast::<IDXGIAdapter3>().ok().and_then(|device| {
                let mut status = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
                unsafe {
                    device.QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &mut status)
                }
                .ok()?;
                Some(status)
            });
            result.push(Adapter {
                name: String::from_utf16_lossy(&desc.Description[..end]),
                dedicated_bytes: desc.DedicatedVideoMemory as u64,
                process_local_bytes: memory.map(|m| m.CurrentUsage),
                process_budget_bytes: memory.map(|m| m.Budget),
            });
        }
        result
    }

    pub(super) fn sample(result: &mut Snapshot, data: &Path) {
        let start = ticks();
        let mut ram = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        if unsafe { GlobalMemoryStatusEx(&mut ram) }.is_ok() {
            result.ram_total_bytes = Some(ram.ullTotalPhys);
            result.ram_available_bytes = Some(ram.ullAvailPhys);
        }
        let mut available = 0;
        let mut total = 0;
        let wide: Vec<u16> = data.as_os_str().encode_wide().chain([0]).collect();
        if unsafe {
            GetDiskFreeSpaceExW(
                PCWSTR(wide.as_ptr()),
                Some(&mut available),
                Some(&mut total),
                None,
            )
        }
        .is_ok()
        {
            result.disk_available_bytes = Some(available);
            result.disk_total_bytes = Some(total);
        }
        result.adapters = adapters();
        if let Some(start) = start {
            std::thread::sleep(Duration::from_millis(150));
            result.cpu_usage_percent = ticks().and_then(|end| cpu_load(start, end));
        }
    }
}

#[tauri::command]
pub(super) async fn hardware_status(
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<Snapshot, String> {
    if window.label() != "main" {
        return Err("Use Settings to inspect hardware.".into());
    }
    let permit = SAMPLER
        .try_acquire()
        .map_err(|_| "Sampling hardware. Try again shortly.")?;
    let data = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        Snapshot::measure(&data)
    })
    .await
    .map_err(|_| "Hardware measurement was interrupted.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_excludes_idle_and_rejects_invalid_samples() {
        let start = Ticks {
            idle: 1,
            kernel: 5,
            user: 2,
        };
        let end = Ticks {
            idle: 6,
            kernel: 15,
            user: 12,
        };
        assert_eq!(cpu_load(start, end), Some(75.0));
        assert_eq!(cpu_load(start, start), None);
        assert_eq!(cpu_load(end, start), None);
        assert_eq!(cpu_load(start, Ticks { idle: 100, ..end }), None);
    }

    #[test]
    fn advice_uses_available_memory_and_does_not_assume_gpu_capacity() {
        let mut snapshot = Snapshot::default();
        snapshot.advise();
        assert!(snapshot.low_spec);
        snapshot.cpu_threads = Some(8);
        snapshot.ram_total_bytes = Some(16 * GIB);
        snapshot.ram_available_bytes = Some(GIB);
        snapshot.advise();
        assert!(snapshot.low_spec);
        snapshot.ram_available_bytes = Some(8 * GIB);
        snapshot.advise();
        assert!(!snapshot.low_spec);
        assert!(snapshot.recommendation.contains("CPU inference"));
    }

    #[test]
    fn snapshot_reads_the_local_machine_without_requiring_a_gpu() {
        let root = tempfile::tempdir().unwrap();
        let current = Snapshot::measure(root.path());
        assert!(current.cpu_threads.is_some_and(|threads| threads > 0));
        assert!(!current.recommendation.is_empty());
        #[cfg(windows)]
        {
            assert!((0.0..=100.0).contains(&current.cpu_usage_percent.unwrap()));
            assert!(current.ram_total_bytes.unwrap() >= current.ram_available_bytes.unwrap());
            assert!(current.disk_total_bytes.unwrap() >= current.disk_available_bytes.unwrap());
            eprintln!(
                "DXGI hardware adapters: {}, local memory counters: {}",
                current.adapters.len(),
                current
                    .adapters
                    .iter()
                    .filter(|a| a.process_local_bytes.is_some())
                    .count()
            );
            for adapter in &current.adapters {
                assert!(!adapter.name.is_empty());
                assert_eq!(
                    adapter.process_local_bytes.is_some(),
                    adapter.process_budget_bytes.is_some()
                );
            }
        }
        #[cfg(not(windows))]
        assert!(current.ram_total_bytes.is_none() && current.cpu_usage_percent.is_none());
    }
}
