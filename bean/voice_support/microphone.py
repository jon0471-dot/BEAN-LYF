"""Windows multimedia capture. Never opens a device at import or during discovery."""
import ctypes as c
from ctypes import wintypes
from threading import Event
from time import monotonic


class _Format(c.Structure):
    _pack_ = 1
    _fields_ = [
        ("tag", c.c_ushort), ("channels", c.c_ushort), ("rate", c.c_uint32),
        ("bytes_per_second", c.c_uint32), ("block_align", c.c_ushort),
        ("bits", c.c_ushort), ("extra_size", c.c_ushort),
    ]


class _Header(c.Structure):
    _fields_ = [
        ("data", c.c_void_p), ("capacity", c.c_uint32), ("count", c.c_uint32),
        ("user", c.c_size_t), ("flags", c.c_uint32), ("loops", c.c_uint32),
        ("next", c.c_void_p), ("reserved", c.c_size_t),
    ]


def capture(seconds: float, cancel: Event) -> bytes:
    """Return 16 kHz mono signed 16-bit PCM from the default input device."""
    if cancel.is_set():
        raise InterruptedError("Recording cancelled.")
    api = c.WinDLL("winmm")
    device = wintypes.HANDLE()
    fmt = _Format(1, 1, 16000, 32000, 2, 16, 0)
    data = c.create_string_buffer(2 * round(16000 * seconds))
    header = _Header(c.addressof(data), len(data))
    block = (device, c.byref(header), c.sizeof(header))

    def check(code):
        if code:
            detail = c.create_unicode_buffer(256)
            api.waveInGetErrorTextW(code, detail, len(detail))
            raise OSError(f"Microphone unavailable ({code}). {detail.value}")

    # WAVE_MAPPER, no callback. Polling keeps the cancel path independent of
    # the driver completing a full multi-second buffer.
    check(api.waveInOpen(c.byref(device), -1, c.byref(fmt), 0, 0, 0))
    try:
        check(api.waveInPrepareHeader(*block))
        try:
            check(api.waveInAddBuffer(*block))
            check(api.waveInStart(device))
            deadline = monotonic() + seconds + 2
            while not header.flags & 1:  # WHDR_DONE
                if cancel.wait(0.02):
                    raise InterruptedError("Recording cancelled.")
                if monotonic() > deadline:
                    raise TimeoutError("The microphone did not deliver audio.")
            return data.raw[:header.count]
        finally:
            api.waveInReset(device)
            api.waveInUnprepareHeader(*block)
    finally:
        api.waveInClose(device)
