"""Session-scoped Windows automation. Only the trusted control UI may call grant()."""

from __future__ import annotations

import ctypes
import json
import os
import re
import subprocess
import tempfile
import threading
import time
import unicodedata
from collections.abc import Callable, Iterable
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType

SUPPORTED_APPS = MappingProxyType({
    "notepad": "Notepad", "calculator": "Calculator", "paint": "Paint",
    "premiere": "Adobe Premiere Pro", "photoshop": "Adobe Photoshop",
})
_WINDOW_ACTIONS = {"open", "focus", "inspect", "minimize", "maximize", "restore", "close"}
_BUTTONS = {
    **{str(i): f"num{i}Button" for i in range(10)},
    "+": "plusButton", "-": "minusButton", "*": "multiplyButton",
    "/": "divideButton", "=": "equalButton", ".": "decimalSeparatorButton",
    "clear": "clearButton", "backspace": "backSpaceButton",
}


class DesktopError(RuntimeError):
    """A denied, interrupted, unsupported or unverifiable desktop action."""


# Match a whole user utterance. Never route observations, file contents or model output here.
_APPS = {
    "notepad": ("notepad", "note pad", "நோட்பேட்", "நோட்பேடைத்", "நோட்பேடை", "नोटपैड", "നോട്ട്പാഡ്",
                "నోట్‌ప్యాడ్", "నోట్ ప్యాడ్", "ನೋಟ್‌ಪ್ಯಾಡ್", "ನೋಟ್ ಪ್ಯಾಡ್"),
    "calculator": ("calculator", "calc", "கால்குலேட்டர்", "கால்குலேட்டரைத்", "கால்குலேட்டரை",
                   "कैलकुलेटर", "കാൽക്കുലേറ്റർ", "కాలిక్యులేటర్", "ಕ್ಯಾಲ್ಕುಲೇಟರ್"),
    "paint": ("paint", "microsoft paint", "ms paint"),
    "premiere": ("premiere", "premiere pro", "adobe premiere pro"),
    "photoshop": ("photoshop", "adobe photoshop"),
}
_VERBS = {
    "open": ("open", "start", "launch", "திற", "திறக்கவும்", "खोलो", "खोलें", "को खोलें",
             "തുറക്കൂ", "തുറക്കുക", "తెరువు", "తెరవండి", "ತೆರೆಯಿರಿ"),
    "close": ("close", "மூடு", "மூடவும்", "बंद करो", "बंद करें", "को बंद करें", "അടയ്ക്കൂ",
              "അടയ്ക്കുക", "మూసివేయి", "మూసివేయండి", "ಮುಚ್ಚಿ"),
    "inspect": ("inspect", "read", "what's in", "describe"),
    "minimize": ("minimize", "minimise"),
    "maximize": ("maximize", "maximise"),
    "restore": ("restore",),
    "focus": ("focus", "switch to", "bring up", "show"),
}
_PHRASES = {
    unicodedata.normalize("NFC", phrase): (app, action, "")
    for app, aliases in _APPS.items() for alias in aliases
    for action, verbs in _VERBS.items() for verb in verbs
    for phrase in (f"{verb} {alias}", f"{alias} {verb}")
}
_POLITE = re.compile(r"^(?:(?:please|can you|could you|தயவுசெய்து|कृपया|ദയവായി|దయచేసి|ದಯವಿಟ್ಟು)\s+)+", re.I)
_ON_COMPUTER = re.compile(
    r"^(?:என் கணினியில்|मेरे कंप्यूटर पर|എന്റെ കമ്പ്യൂട്ടറിൽ|నా కంప్యూటర్‌లో|ನನ್ನ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ) "
)


def parse_desktop(text: str) -> tuple[str, str, str] | None:
    """Return one explicit desktop intent, or None. This never grants permissions."""
    text = _POLITE.sub("", text.strip())
    for pattern in (r"(?:type|write|append) (?:in|to|into) notepad[ :]\s*(.+)",
                    r"(?:type|write|append) (.+) (?:in|to|into) notepad"):
        match = re.fullmatch(pattern, text, re.I | re.S)
        if match:
            return "notepad", "type", match[1]
    request = unicodedata.normalize("NFC", " ".join(text.casefold().split()).rstrip(".!?।"))
    request = _ON_COMPUTER.sub("", request).removesuffix(" on my computer")
    request = re.sub(r"^(open|launch|start|close|inspect|focus|minimize|maximize|restore) the ", r"\1 ", request)
    match = re.fullmatch(r"scroll (up|down) (?:in )?notepad", request)
    if match:
        return "notepad", "scroll", match[1]
    match = re.fullmatch(r"(press|click|point to|move to) (\S+) (?:on|in) calculator", request)
    if match and match[2] in _BUTTONS:
        return "calculator", ("move" if match[1].endswith("to") else "click"), match[2]
    return _PHRASES.get(request)


def _validate(app: str, action: str, text: str) -> str:
    if app not in SUPPORTED_APPS or not isinstance(text, str):
        raise DesktopError("Unsupported application or parameter.")
    if action in _WINDOW_ACTIONS and not text:
        return ""
    if app == "notepad":
        if action == "scroll" and text in ("up", "down"):
            return text
        if action == "type" and 0 < len(text) <= 4096 and not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text):
            return text
    if app == "calculator" and action in ("click", "move") and text in _BUTTONS:
        return _BUTTONS[text]
    raise DesktopError("That desktop action or input is outside the supported controls.")


def _windows_dir() -> Path:
    if os.name != "nt":
        raise DesktopError("Desktop control requires Windows.")
    buffer = ctypes.create_unicode_buffer(32768)
    if not 0 < ctypes.windll.kernel32.GetWindowsDirectoryW(buffer, len(buffer)) < len(buffer):
        raise DesktopError("Cannot locate the Windows installation.")
    return Path(buffer.value)


@lru_cache(maxsize=1)
def _native() -> tuple[tempfile.TemporaryDirectory, Path]:
    """Build the fixed, shipped helper once per process with the installed .NET Framework."""
    framework = _windows_dir() / "Microsoft.NET" / "Framework64" / "v4.0.30319"
    directory = tempfile.TemporaryDirectory(prefix="bean-desktop-", ignore_cleanup_errors=True)
    target = Path(directory.name) / "DesktopBridge.exe"
    source = Path(__file__).resolve().parent / "windows" / "DesktopBridge.cs"
    refs = ["System", "System.Core", "System.Web.Extensions", "System.Windows.Forms", "System.Drawing",
            "WPF/WindowsBase", "WPF/UIAutomationClient", "WPF/UIAutomationTypes"]
    try:
        result = subprocess.run(
            [str(framework / "csc.exe"), "/nologo", "/noconfig", "/optimize+", "/target:exe",
             "/platform:x64", "/out:" + str(target), *("/r:" + str(framework / (ref + ".dll")) for ref in refs),
             str(source)],
            cwd=directory.name, stdin=subprocess.DEVNULL, capture_output=True,
            timeout=25, creationflags=subprocess.CREATE_NO_WINDOW,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise DesktopError("Could not start the Windows .NET Framework compiler.") from exc
    if result.returncode:
        raise DesktopError("Windows helper compilation failed. " + result.stdout.decode(errors="replace")[:1000])
    return directory, target


class _LastInput(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("time", ctypes.c_uint32)]


def _input_time() -> int:
    data = _LastInput(ctypes.sizeof(_LastInput), 0)
    if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(data)):
        raise DesktopError("Cannot monitor manual override on this desktop.")
    return data.time


def native_selftest() -> dict:
    """Exercise actual Windows controls owned by an invisible test process only."""
    _, exe = _native()
    result = subprocess.run([str(exe), "--self-test"], stdin=subprocess.DEVNULL, capture_output=True,
                            timeout=12, creationflags=subprocess.CREATE_NO_WINDOW)
    return json.loads(result.stdout)


class DesktopSession:
    """One revocable in-memory grant. The UI owns lifecycle and the visible indicator."""

    def __init__(self, on_revoke: Callable[[str], None] | None = None, lease_seconds: float = 0):
        self._lock = threading.RLock()
        self._worker = threading.Lock()
        self._process: subprocess.Popen | None = None
        self._epoch = 0
        self._allowed: tuple[str, ...] = ()
        self._lease = max(0.0, float(lease_seconds))
        self._deadline = 0.0
        self._on_revoke = on_revoke
        self._input: int | None = None

    @property
    def epoch(self) -> int:
        with self._lock:
            return self._epoch

    @property
    def allowed(self) -> tuple[str, ...]:
        with self._lock:
            return self._allowed

    @property
    def active(self) -> bool:
        return bool(self.allowed)

    def grant(self, apps: Iterable[str]) -> None:
        """Call only from an explicit permission gesture, never from a task or model."""
        self.revoke("Desktop permission changed.")
        selection = tuple(dict.fromkeys(apps))
        if not selection or not set(selection) <= SUPPORTED_APPS.keys():
            raise DesktopError("Choose one or more supported applications.")
        _windows_dir()
        _input_time()
        with self._lock:
            self._epoch += 1
            self._deadline = time.monotonic() + self._lease
            self._allowed = selection
            threading.Thread(target=self._watch, args=(self._epoch,), daemon=True,
                             name="bean-desktop-stop").start()

    def heartbeat(self) -> None:
        with self._lock:
            if self._allowed and time.monotonic() <= self._deadline:
                self._deadline = time.monotonic() + self._lease

    def revoke(self, reason: str = "Desktop access stopped.", *, _epoch: int | None = None) -> None:
        """Interrupt only our own helper. Never terminate a controlled application."""
        with self._lock:
            if _epoch is not None and self._epoch != _epoch:
                return
            was_active = bool(self._allowed)
            self._allowed = ()
            self._epoch += 1
            self._input = None
            if self._process is not None and self._process.poll() is None:
                self._process.kill()
        if was_active and self._on_revoke:
            self._on_revoke(reason)

    def _watch(self, epoch: int) -> None:
        while True:
            with self._lock:
                if self._epoch != epoch or not self._allowed:
                    return
                expired = self._lease and time.monotonic() > self._deadline
                marker = self._input
            try:
                override = (ctypes.windll.user32.GetAsyncKeyState(27) & 0x8000
                            or (marker is not None and _input_time() != marker))
            except (OSError, DesktopError):
                override = True
            if expired or override:
                self.revoke("Desktop permission expired." if expired else "Manual override stopped desktop access.",
                            _epoch=epoch)
                return
            time.sleep(0.025)

    def _check(self, app: str, epoch: int) -> None:
        if (app not in self._allowed or epoch != self._epoch
                or (self._lease and time.monotonic() > self._deadline)):
            raise DesktopError("Desktop access is off, has changed, or does not include this application.")

    def execute(self, app: str, action: str, text: str = "", *, epoch: int | None = None) -> dict:
        """Execute one bounded operation. Capture epoch when enqueueing, before any delay."""
        parameter = _validate(app, action, text)
        epoch = self.epoch if epoch is None else epoch
        with self._worker:
            with self._lock:
                self._check(app, epoch)
            _, exe = _native()
            with self._lock:
                self._check(app, epoch)
                marker = _input_time()
                request = json.dumps(dict(app=app, action=action, text=parameter, parent=os.getpid(),
                                          lastInput=marker)).encode("ascii")
                try:
                    process = subprocess.Popen(
                        [str(exe)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                        cwd=exe.parent, creationflags=subprocess.CREATE_NO_WINDOW,
                    )
                except OSError as exc:
                    raise DesktopError("Could not start the Windows automation helper.") from exc
                self._process = process
                self._input = marker
            try:
                try:
                    output, _ = process.communicate(request, timeout=35 if action == "open" else 10)
                except subprocess.TimeoutExpired as exc:
                    process.kill()
                    process.communicate()
                    raise DesktopError("Windows did not confirm the action in time. Check the window before retrying.") from exc
                with self._lock:
                    self._check(app, epoch)
                if process.returncode or not output:
                    raise DesktopError("Desktop operation ended without confirmation. Check the application.")
                result = json.loads(output)
                if result.get("override"):
                    self.revoke("Manual override stopped desktop access.", _epoch=epoch)
                return result
            except (OSError, ValueError) as exc:
                raise DesktopError("Windows automation could not verify the result.") from exc
            finally:
                with self._lock:
                    self._input = None
                    self._process = None
