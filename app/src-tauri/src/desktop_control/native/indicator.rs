use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
    time::Duration,
};
use windows::{
    core::w,
    Win32::UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE},
        WindowsAndMessaging::*,
    },
};

/// Independent message pump so the Stop control works even during slow UIA calls.
pub(super) struct Indicator {
    done: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}

impl Indicator {
    pub(super) fn show(stop: Arc<AtomicBool>) -> Result<Self, String> {
        let (sender, receiver) = mpsc::sync_channel(1);
        let done = Arc::new(AtomicBool::new(false));
        let closed = done.clone();
        let worker = thread::Builder::new()
            .name("desktop-stop".into())
            .spawn(move || {
                // This thread owns, pumps and destroys its only HWND. WS_EX_NOACTIVATE
                // keeps observation from stealing keyboard focus from the checked target.
                unsafe {
                    let Ok(hwnd) = CreateWindowExW(
                        WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                        w!("BUTTON"),
                        w!("BEAN LYF observing Notepad  ·  Click or Esc to STOP"),
                        WS_POPUP | WS_VISIBLE | WS_BORDER,
                        16,
                        16,
                        500,
                        48,
                        None,
                        None,
                        None,
                        None,
                    ) else {
                        return;
                    };
                    let _ = sender.send(());
                    let mut message = MSG::default();
                    while !closed.load(Ordering::Acquire) {
                        while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                            if matches!(message.message, WM_CLOSE | WM_LBUTTONDOWN | WM_QUIT) {
                                stop.store(true, Ordering::Release);
                                continue;
                            }
                            let _ = TranslateMessage(&message);
                            DispatchMessageW(&message);
                        }
                        if GetAsyncKeyState(VK_ESCAPE.0 as i32) < 0
                            || !IsWindowVisible(hwnd).as_bool()
                        {
                            stop.store(true, Ordering::Release);
                        }
                        thread::sleep(Duration::from_millis(12));
                    }
                    let _ = DestroyWindow(hwnd);
                }
            })
            .map_err(|_| "Couldn't start the desktop Stop control.")?;
        let indicator = Self {
            done,
            worker: Some(worker),
        };
        receiver
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| "Can't show observation status. Desktop control blocked.")?;
        Ok(indicator)
    }
}

impl Drop for Indicator {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
