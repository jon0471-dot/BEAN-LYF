//! A private top-down Win32 bitmap with a virtual origin. Nothing in this
//! fixture obtains a display DC, window handle or input state.
use super::*;

pub(in super::super) fn snapshot(
    crop: RECT,
    check: impl Fn() -> Result<(), String>,
) -> Result<String, String> {
    let (width, height) = (3072, 384);
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits = std::ptr::null_mut();
    let mut memory = Surface {
        buffer: unsafe { CreateCompatibleDC(None) },
        bitmap: HBITMAP::default(),
    };
    assert!(!memory.buffer.is_invalid());
    memory.bitmap = unsafe {
        CreateDIBSection(
            Some(memory.buffer),
            &info,
            DIB_RGB_COLORS,
            &mut bits,
            None,
            0,
        )
    }
    .unwrap();
    assert!(!bits.is_null());
    // A 32-bit DIB has no row padding. Fill it before selecting it for GDI.
    let pixels =
        unsafe { std::slice::from_raw_parts_mut(bits.cast::<u32>(), (width * height) as usize) };
    for (index, pixel) in pixels.iter_mut().enumerate() {
        let x = index as i32 % width - 1024;
        let y = index as i32 / width - 128;
        *pixel = match (x, y) {
            (-960..=-449, -128..=-33) => 0xe03412,
            (0..=511, 0..=63) => 0x217bd8,
            (-768..=1791, -96..=159) => 0x102030,
            _ => 0xff00ff, // excluded area
        };
    }
    let old = unsafe { SelectObject(memory.buffer, memory.bitmap.into()) };
    assert!(!old.is_invalid());
    assert!(unsafe { SetWindowOrgEx(memory.buffer, -1024, -128, None) }.as_bool());
    let image = encode_crop(memory.buffer, crop, check);
    assert!(!unsafe { SelectObject(memory.buffer, old) }.is_invalid());
    image
}
