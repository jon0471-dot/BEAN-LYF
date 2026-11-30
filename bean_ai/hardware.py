"""Best-effort local hardware inventory with explicit unknown values."""
from __future__ import annotations

import ctypes
import os
import platform
import re
import shutil
import subprocess
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True, slots=True)
class GPUDevice:
    name: str
    vendor: str
    total_memory_bytes: int | None
    free_memory_bytes: int | None
    compute_backend: str | None
    driver_version: str | None = None


@dataclass(frozen=True, slots=True)
class HardwareSnapshot:
    operating_system: str
    architecture: str
    logical_cpu_count: int
    physical_memory_bytes: int | None
    available_memory_bytes: int | None
    gpus: tuple[GPUDevice, ...]
    detection_notes: tuple[str, ...]
    cuda_compatibility_version: str | None = None

    @property
    def total_vram_bytes(self) -> int | None:
        if not self.gpus or any(g.total_memory_bytes is None for g in self.gpus):
            return None
        return sum(int(g.total_memory_bytes) for g in self.gpus)

    @property
    def available_vram_bytes(self) -> int | None:
        if not self.gpus or any(g.free_memory_bytes is None for g in self.gpus):
            return None
        return sum(int(g.free_memory_bytes) for g in self.gpus)

    def to_dict(self) -> dict[str, Any]:
        result = asdict(self)
        result["gpus"] = [asdict(gpu) for gpu in self.gpus]
        result["total_vram_bytes"] = self.total_vram_bytes
        result["available_vram_bytes"] = self.available_vram_bytes
        return result


def _linux_memory() -> tuple[int | None, int | None]:
    try:
        values: dict[str, int] = {}
        for line in Path("/proc/meminfo").read_text().splitlines():
            key, _, rest = line.partition(":")
            pieces = rest.split()
            if pieces and pieces[0].isdigit():
                values[key] = int(pieces[0]) * 1024
        return values.get("MemTotal"), values.get("MemAvailable")
    except OSError:
        return None, None


def _windows_memory() -> tuple[int | None, int | None]:
    class MemoryStatus(ctypes.Structure):
        _fields_ = [
            ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
            ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
        ]
    try:
        status = MemoryStatus()
        status.dwLength = ctypes.sizeof(status)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            return int(status.ullTotalPhys), int(status.ullAvailPhys)
    except (AttributeError, OSError):
        pass
    return None, None


def _mac_memory() -> tuple[int | None, int | None]:
    if not shutil.which("sysctl"):
        return None, None
    try:
        total = subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=2, check=True)
        vm = subprocess.run(["vm_stat"], capture_output=True, text=True, timeout=2, check=True)
        page_size = 4096
        free_pages = 0
        for line in vm.stdout.splitlines():
            if "page size of" in line:
                digits = "".join(ch for ch in line if ch.isdigit())
                if digits:
                    page_size = int(digits)
            if line.startswith(("Pages free:", "Pages inactive:", "Pages speculative:")):
                digits = "".join(ch for ch in line.split(":", 1)[1] if ch.isdigit())
                if digits:
                    free_pages += int(digits)
        return int(total.stdout.strip()), free_pages * page_size
    except (OSError, ValueError, subprocess.SubprocessError):
        return None, None


def _nvidia_gpus() -> list[GPUDevice]:
    command = shutil.which("nvidia-smi")
    if not command:
        return []
    try:
        result = subprocess.run(
            [command, "--query-gpu=name,memory.total,memory.free,driver_version", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=3, check=True,
        )
        devices = []
        for line in result.stdout.splitlines():
            parts = [part.strip() for part in line.split(",", 3)]
            if len(parts) != 4:
                continue
            total, free = int(parts[1]) * 1024 * 1024, int(parts[2]) * 1024 * 1024
            devices.append(GPUDevice(parts[0], "nvidia", total, free, "cuda", parts[3] or None))
        return devices
    except (OSError, ValueError, subprocess.SubprocessError):
        return []


def _nvidia_cuda_compatibility_version() -> str | None:
    command = shutil.which("nvidia-smi")
    if not command:
        return None
    try:
        result = subprocess.run([command], capture_output=True, text=True, timeout=3, check=True)
    except (OSError, subprocess.SubprocessError):
        return None
    match = re.search(r"CUDA Version:\s*([0-9]+(?:\.[0-9]+)*)", result.stdout + result.stderr)
    return match.group(1) if match else None


def _amd_sysfs_gpus() -> list[GPUDevice]:
    devices: list[GPUDevice] = []
    for total_file in Path("/sys/class/drm").glob("card[0-9]*/device/mem_info_vram_total"):
        free_file = total_file.with_name("mem_info_vram_used")
        try:
            total = int(total_file.read_text().strip())
            used = int(free_file.read_text().strip())
            name = total_file.parents[1].name
            devices.append(GPUDevice(name, "amd", total, max(0, total - used), "rocm" if shutil.which("rocminfo") else None))
        except (OSError, ValueError):
            continue
    return devices


def detect_hardware() -> HardwareSnapshot:
    system = platform.system().lower()
    notes: list[str] = []
    if system == "linux":
        total_ram, free_ram = _linux_memory()
    elif system == "windows":
        total_ram, free_ram = _windows_memory()
    elif system == "darwin":
        total_ram, free_ram = _mac_memory()
    else:
        total_ram, free_ram = None, None
        notes.append(f"RAM inventory is not implemented for {system or 'unknown OS'}.")
    gpus = _nvidia_gpus()
    cuda_compatibility_version = _nvidia_cuda_compatibility_version() if gpus else None
    if not gpus:
        gpus = _amd_sysfs_gpus()
    if not gpus:
        notes.append("No GPU inventory adapter succeeded; GPU/VRAM capability is unknown, not zero.")
    elif any(gpu.vendor == "nvidia" for gpu in gpus) and cuda_compatibility_version is None:
        notes.append("NVIDIA driver was detected, but nvidia-smi did not report its CUDA compatibility version.")
    if total_ram is None or free_ram is None:
        notes.append("System RAM could not be measured; resource admission must not assume a fit.")
    return HardwareSnapshot(
        operating_system=platform.platform(), architecture=platform.machine(),
        logical_cpu_count=os.cpu_count() or 1, physical_memory_bytes=total_ram,
        available_memory_bytes=free_ram, gpus=tuple(gpus), detection_notes=tuple(notes),
        cuda_compatibility_version=cuda_compatibility_version,
    )
