//! Explicit one-shot, in-memory observation. Return private results separately
//! from the fixed summary so neither narration nor the activity log sees them.
use super::{Report, Session};
use base64::{engine::general_purpose::STANDARD, Engine};
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::Gdi::*,
        UI::WindowsAndMessaging::*,
    },
};

const MAX_WINDOWS: usize = 40;
const FAILED: &str = "Windows could not capture the requested area.";

pub(super) fn title(hwnd: HWND) -> String {
    let mut text = [0u16; 257];
    let count = unsafe { GetWindowTextW(hwnd, &mut text) } as usize;
    String::from_utf16_lossy(&text[..count]).replace(['\r', '\n', '\t'], " ")
}

fn visible_windows(session: &Session<'_>) -> Result<Vec<HWND>, String> {
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> BOOL {
        // EnumWindows is synchronous and never retains this stack pointer.
        let handles = unsafe { &mut *(data.0 as *mut Vec<HWND>) };
        if handles.len() < MAX_WINDOWS
            && unsafe { IsWindowVisible(hwnd) }.as_bool()
            && unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32 & WS_EX_TOOLWINDOW.0 == 0
            && unsafe { GetWindowTextLengthW(hwnd) } > 0
        {
            handles.push(hwnd);
        }
        BOOL(1)
    }
    session.check()?;
    let mut handles = Vec::<HWND>::with_capacity(MAX_WINDOWS);
    unsafe {
        EnumWindows(
            Some(collect),
            LPARAM((&mut handles as *mut Vec<HWND>) as isize),
        )
    }
    .map_err(|_| "Windows could not list the visible windows.")?;
    session.check()?;
    if handles.len() >= MAX_WINDOWS {
        return Err(
            "Too many visible windows to identify a unique target. Close unused windows first."
                .into(),
        );
    }
    Ok(handles)
}

pub(super) fn switch_to(name: &str, session: &Session<'_>) -> Result<Report, String> {
    let matching: Vec<_> = visible_windows(session)?
        .into_iter()
        .filter(|h| title(*h).eq_ignore_ascii_case(name))
        .collect();
    let &[window] = matching.as_slice() else {
        return Err(
            "Use the complete title of one visible window. Ask which windows are open first."
                .into(),
        );
    };
    super::control::eligible(window)?;
    let pid = super::process_of(window);
    session.check()?;
    if pid == 0 || !title(window).eq_ignore_ascii_case(name) {
        return Err("The window changed before activation.".into());
    }
    if !unsafe { SetForegroundWindow(window) }.as_bool() {
        return Err("Windows declined the switch. Bring the app forward manually.".into());
    }
    session.wait()?;
    if unsafe { GetForegroundWindow() } != window
        || super::process_of(window) != pid
        || !title(window).eq_ignore_ascii_case(name)
    {
        return Err("Windows did not confirm the requested foreground window.".into());
    }
    Ok(Report::verified(
        "The requested window is in the foreground.",
    ))
}

pub(super) fn windows(session: &Session<'_>) -> Result<Report, String> {
    let active = unsafe { GetForegroundWindow() };
    if active.is_invalid() {
        return Err("Windows has no active window.".into());
    }
    let handles = visible_windows(session)?;
    let mut lines = vec![format!("Active · {}", title(active))];
    for hwnd in handles {
        session.check()?;
        if hwnd != active && unsafe { IsWindowVisible(hwnd) }.as_bool() {
            let name = title(hwnd);
            if !name.is_empty() {
                lines.push(name);
            }
        }
    }
    if active != unsafe { GetForegroundWindow() } {
        return Err("The active window changed. Try again.".into());
    }
    session.check()?;
    Ok(Report {
        text: Some(lines.join("\n")),
        ..Report::verified("I checked which windows are open. Titles are in your local preview.")
    })
}

fn preview_size(width: i32, height: i32) -> Result<(i32, i32), String> {
    if !(1..=32768).contains(&width) || !(1..=32768).contains(&height) {
        return Err(FAILED.into());
    }
    let scale = 1.0f64.min(1280.0 / width as f64).min(800.0 / height as f64);
    Ok((
        ((width as f64 * scale) as i32).max(1),
        ((height as f64 * scale) as i32).max(1),
    ))
}

// Keep GDI objects scoped to one thread. Re-select the original object before
// GetDIBits, then release everything before encoding or handing data to IPC.
struct Screen(HDC);
impl Screen {
    fn acquire(session: &Session<'_>) -> Result<Self, String> {
        session.check()?;
        let dc = unsafe { GetDC(None) };
        if dc.is_invalid() {
            return Err(FAILED.into());
        }
        Ok(Self(dc))
    }
}
impl Drop for Screen {
    fn drop(&mut self) {
        unsafe {
            ReleaseDC(None, self.0);
        }
    }
}

struct Surface {
    buffer: HDC,
    bitmap: HBITMAP,
}

impl Drop for Surface {
    fn drop(&mut self) {
        unsafe {
            if !self.buffer.is_invalid() {
                let _ = DeleteDC(self.buffer);
            }
            if !self.bitmap.is_invalid() {
                let _ = DeleteObject(self.bitmap.into());
            }
        }
    }
}

fn capture(
    session: &Session<'_>,
    origin: (i32, i32),
    source: (i32, i32),
    size: (i32, i32),
) -> Result<Vec<u8>, String> {
    let screen = Screen::acquire(session)?;
    copy_pixels(screen.0, origin, source, size, || session.check())
}

// Borrow a source DC for one copy. Only Screen::acquire can supply the
// desktop DC. The isolated fixture supplies a memory bitmap instead.
fn copy_pixels(
    dc: HDC,
    origin: (i32, i32),
    source: (i32, i32),
    size: (i32, i32),
    check: impl Fn() -> Result<(), String>,
) -> Result<Vec<u8>, String> {
    let (width, height) = size;
    let surface = Surface {
        buffer: unsafe { CreateCompatibleDC(Some(dc)) },
        bitmap: unsafe { CreateCompatibleBitmap(dc, width, height) },
    };
    if surface.buffer.is_invalid() || surface.bitmap.is_invalid() {
        return Err(FAILED.into());
    }
    let previous = unsafe { SelectObject(surface.buffer, surface.bitmap.into()) };
    if previous.is_invalid() {
        return Err(FAILED.into());
    }
    check()?;
    let copied = unsafe {
        StretchBlt(
            surface.buffer,
            0,
            0,
            width,
            height,
            Some(dc),
            origin.0,
            origin.1,
            source.0,
            source.1,
            SRCCOPY,
        )
    };
    if unsafe { SelectObject(surface.buffer, previous) }.is_invalid() || !copied.as_bool() {
        return Err(FAILED.into());
    }
    check()?;
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height, // top-down order
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let read = unsafe {
        GetDIBits(
            surface.buffer,
            surface.bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        )
    };
    if read != height {
        return Err(FAILED.into());
    }
    Ok(pixels)
}

fn png_preview((width, height): (i32, i32), mut pixels: Vec<u8>) -> Result<String, String> {
    for pixel in pixels.as_chunks_mut::<4>().0 {
        pixel.swap(0, 2); // Win32 BGRX -> RGBA
        pixel[3] = 255;
    }
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, width as u32, height as u32);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|_| FAILED)?;
        writer.write_image_data(&pixels).map_err(|_| FAILED)?;
        writer.finish().map_err(|_| FAILED)?;
    }
    Ok(STANDARD.encode(bytes))
}

pub(super) fn screen(session: &Session<'_>) -> Result<Report, String> {
    let source = unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
    let size = preview_size(source.0, source.1)?;
    let pixels = capture(session, (0, 0), source, size)?;
    session.check()?;
    let snapshot = png_preview(size, pixels)?;
    session.check()?;
    Ok(Report {
        snapshot: Some(snapshot),
        ..Report::verified("I captured one local preview of your primary display.")
    })
}

pub(super) fn clip(a: RECT, b: RECT) -> Option<RECT> {
    let area = RECT {
        left: a.left.max(b.left),
        top: a.top.max(b.top),
        right: a.right.min(b.right),
        bottom: a.bottom.min(b.bottom),
    };
    (area.left < area.right && area.top < area.bottom).then_some(area)
}

pub(super) fn window_crop(hwnd: HWND) -> Result<RECT, String> {
    let mut window = RECT::default();
    let display = unsafe {
        if IsIconic(hwnd).as_bool() {
            return Err("Selected window is minimized.".into());
        }
        GetWindowRect(hwnd, &mut window).map_err(|_| FAILED)?;
        let left = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let top = GetSystemMetrics(SM_YVIRTUALSCREEN);
        RECT {
            left,
            top,
            right: left
                .checked_add(GetSystemMetrics(SM_CXVIRTUALSCREEN))
                .ok_or(FAILED)?,
            bottom: top
                .checked_add(GetSystemMetrics(SM_CYVIRTUALSCREEN))
                .ok_or(FAILED)?,
        }
    };
    clip(window, display).ok_or_else(|| "Selected window is outside the desktop.".into())
}

pub(super) fn snapshot_crop(session: &Session<'_>, crop: RECT) -> Result<String, String> {
    let screen = Screen::acquire(session)?;
    encode_crop(screen.0, crop, || session.check())
}

fn encode_crop(
    dc: HDC,
    crop: RECT,
    check: impl Fn() -> Result<(), String>,
) -> Result<String, String> {
    let source = (
        crop.right.saturating_sub(crop.left),
        crop.bottom.saturating_sub(crop.top),
    );
    let size = preview_size(source.0, source.1)?;
    let pixels = copy_pixels(dc, (crop.left, crop.top), source, size, &check)?;
    check()?;
    png_preview(size, pixels)
}

#[cfg(test)]
pub(super) mod fixture;

fn changed_pixels(before: &[u8], after: &[u8]) -> Result<usize, String> {
    if before.len() != after.len() || before.is_empty() || !before.len().is_multiple_of(4) {
        return Err("The display changed size during observation.".into());
    }
    Ok(before
        .as_chunks::<4>()
        .0
        .iter()
        .zip(after.as_chunks::<4>().0)
        .filter(|(a, b)| (0..3).any(|i| a[i].abs_diff(b[i]) > 16))
        .count())
}

pub(super) fn watch(session: &Session<'_>) -> Result<Report, String> {
    use std::time::{Duration, Instant};
    let dimensions = || unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
    let source = dimensions();
    preview_size(source.0, source.1)?;
    let scale = (320. / f64::from(source.0))
        .min(180. / f64::from(source.1))
        .min(1.);
    let size = (
        (f64::from(source.0) * scale).round() as i32,
        (f64::from(source.1) * scale).round() as i32,
    );
    if size.0 < 1 || size.1 < 1 {
        return Err(FAILED.into());
    }
    let mut previous = capture(session, (0, 0), source, size)?;
    let mut summary = vec!["Primary display · changed pixels between samples".to_string()];
    for second in 1..=5 {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(1) {
            session.wait()?;
        }
        if dimensions() != source {
            return Err("Display layout changed. Observation stopped.".into());
        }
        let next = capture(session, (0, 0), source, size)?;
        let count = changed_pixels(&previous, &next)?;
        summary.push(format!(
            "{second} s · {:.1}%",
            400. * count as f64 / previous.len() as f64
        ));
        previous = next;
    }
    session.check()?;
    Ok(Report {
        text: Some(summary.join("\n")),
        ..Report::verified(
            "Compared six local samples. Pixel changes do not prove that a task succeeded.",
        )
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn change_summary_counts_colour_changes_only() {
        let a = [0, 10, 20, 5, 90, 70, 50, 0];
        let b = [1, 11, 21, 255, 90, 70, 80, 1];
        assert_eq!(super::changed_pixels(&a, &b).unwrap(), 1);
        assert!(super::changed_pixels(&a, &b[..4]).is_err());
    }
    use super::*;
    #[test]
    fn preview_is_bounded_and_converts_win32_colour_without_capturing_anything() {
        assert_eq!(preview_size(3840, 2160).unwrap(), (1280, 720));
        assert_eq!(preview_size(1000, 2000).unwrap(), (400, 800));
        assert_eq!(preview_size(320, 200).unwrap(), (320, 200));
        assert!(preview_size(0, 200).is_err());
        assert!(preview_size(i32::MAX, 200).is_err());
        let encoded = png_preview((1, 1), vec![10, 20, 30, 0]).unwrap();
        let bytes = STANDARD.decode(encoded).unwrap();
        let mut decoder = png::Decoder::new(&bytes[..]).read_info().unwrap();
        let mut pixel = [0u8; 4];
        decoder.next_frame(&mut pixel).unwrap();
        assert_eq!(pixel, [30, 20, 10, 255]);
    }
}
