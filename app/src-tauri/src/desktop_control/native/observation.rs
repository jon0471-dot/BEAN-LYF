//! Explicit one-shot, in-memory observation. Return private results separately
//! from the fixed summary so neither narration nor the activity log sees them.
use super::{Report, Session};
use base64::{engine::general_purpose::STANDARD, Engine};
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM},
        Graphics::Gdi::*,
        UI::WindowsAndMessaging::*,
    },
};

const MAX_WINDOWS: usize = 40;
const FAILED: &str = "Windows could not capture the primary display.";

fn title(hwnd: HWND) -> String {
    let mut text = [0u16; 257];
    let count = unsafe { GetWindowTextW(hwnd, &mut text) } as usize;
    String::from_utf16_lossy(&text[..count]).replace(['\r', '\n', '\t'], " ")
}

pub(super) fn windows(session: &Session<'_>) -> Result<Report, String> {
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
    let active = unsafe { GetForegroundWindow() };
    if active.is_invalid() {
        return Err("Windows has no active window.".into());
    }
    let mut handles = Vec::<HWND>::with_capacity(MAX_WINDOWS);
    unsafe {
        EnumWindows(
            Some(collect),
            LPARAM((&mut handles as *mut Vec<HWND>) as isize),
        )
    }
    .map_err(|_| "Windows could not list the visible windows.")?;
    session.check()?;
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
struct Surface {
    screen: HDC,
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
            if !self.screen.is_invalid() {
                ReleaseDC(None, self.screen);
            }
        }
    }
}

fn capture(session: &Session<'_>, source: (i32, i32), size: (i32, i32)) -> Result<Vec<u8>, String> {
    let (width, height) = size;
    let mut surface = Surface {
        screen: unsafe { GetDC(None) },
        buffer: HDC::default(),
        bitmap: HBITMAP::default(),
    };
    if surface.screen.is_invalid() {
        return Err(FAILED.into());
    }
    surface.buffer = unsafe { CreateCompatibleDC(Some(surface.screen)) };
    surface.bitmap = unsafe { CreateCompatibleBitmap(surface.screen, width, height) };
    if surface.buffer.is_invalid() || surface.bitmap.is_invalid() {
        return Err(FAILED.into());
    }
    let previous = unsafe { SelectObject(surface.buffer, surface.bitmap.into()) };
    if previous.is_invalid() {
        return Err(FAILED.into());
    }
    session.check()?;
    let copied = unsafe {
        StretchBlt(
            surface.buffer,
            0,
            0,
            width,
            height,
            Some(surface.screen),
            0,
            0,
            source.0,
            source.1,
            SRCCOPY,
        )
    };
    if unsafe { SelectObject(surface.buffer, previous) }.is_invalid() || !copied.as_bool() {
        return Err(FAILED.into());
    }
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
    let pixels = capture(session, source, size)?;
    session.check()?;
    let snapshot = png_preview(size, pixels)?;
    session.check()?;
    Ok(Report {
        snapshot: Some(snapshot),
        ..Report::verified("I captured one local preview of your primary display.")
    })
}

#[cfg(test)]
mod tests {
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
