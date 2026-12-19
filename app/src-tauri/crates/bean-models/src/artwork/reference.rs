//! The pinned SD 1.5 runtime accepts --init-img as a seekable image path.
//! Its scratch input contains only composited, resized RGB pixels. No source
//! filename, ancillary PNG chunks, or fully transparent RGB data cross the IPC.
use super::{checkpoint, AtomicBool, Digest, Image, ImageRequest, Path, Result, Sha256, Write};
use std::process::Command;
use tempfile::NamedTempFile;

const STRENGTH: f64 = 0.55;
const BACKGROUND: u8 = 240;

pub(super) struct Reference {
    rgb: Image,
    source_sha256: String,
}

impl Reference {
    pub(super) fn prepare(
        request: &ImageRequest,
        source: &[u8],
        cancel: &AtomicBool,
    ) -> Result<Self> {
        checkpoint(cancel)?;
        if request.steps < 2 {
            return Err("Image guidance needs at least two sampling steps".into());
        }
        let original = Image::decode(source)?;
        // The PNG decoder stops at IEND. Do not accept extra data after that
        // first terminator, even a second PNG with its own valid IEND.
        let mut chunks = &source[8..];
        while !chunks.is_empty() {
            let header = chunks.get(..8).ok_or("Truncated reference chunk")?;
            let len = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
            let end = len.checked_add(12).ok_or("Reference chunk overflow")?;
            let rest = chunks.get(end..).ok_or("Truncated reference data")?;
            if &header[4..] == b"IEND" && !rest.is_empty() {
                return Err("Unexpected data following reference PNG".into());
            }
            chunks = rest;
        }
        let rgb = fit(&original, request.width, request.height, cancel)?;
        if rgb.contrast() < 2. || original.contrast() < 2. {
            return Err("Choose a visible reference with more detail".into());
        }
        Ok(Self {
            rgb,
            source_sha256: format!("{:x}", Sha256::digest(source)),
        })
    }

    pub(super) fn attach(&self, directory: &Path, cmd: &mut Command) -> Result<NamedTempFile> {
        let mut file = tempfile::Builder::new()
            .suffix(".png")
            .tempfile_in(directory)
            .map_err(|_| "Cannot prepare local image guidance")?;
        file.write_all(&self.rgb.encode()?)
            .map_err(|_| "Cannot stage local image guidance")?;
        // The caller supplies this exact working directory. The relative
        // filename is generated locally and contains no component of the source.
        cmd.arg("--init-img")
            .arg(file.path().file_name().ok_or("Invalid scratch path")?)
            .arg("--strength")
            .arg(STRENGTH.to_string())
            .arg("--disable-image-metadata");
        Ok(file)
    }

    pub(super) fn check_output(&self, image: &Image, hash: &str) -> Result<()> {
        if self.source_sha256 == hash
            || self.rgb.data.as_chunks::<3>().0.iter().eq(image
                .data
                .chunks_exact(image.channels)
                .map(|pixel| &pixel[..3]))
        {
            return Err("The runtime returned the reference unchanged".into());
        }
        Ok(())
    }

    pub(super) fn record(self, provenance: &mut serde_json::Value) {
        provenance["reference_sha256"] = self.source_sha256.into();
        provenance["reference_strength"] = STRENGTH.into();
    }
}

// Sample at pixel centers. Composite alpha before interpolation so hidden RGB
// values cannot leak into visible edges. Center fitting preserves aspect ratio.
fn fit(input: &Image, width: u32, height: u32, cancel: &AtomicBool) -> Result<Image> {
    let (w, h) = (width as usize, height as usize);
    let (iw, ih) = (input.width as usize, input.height as usize);
    let scale = (w as f64 / iw as f64).min(h as f64 / ih as f64);
    let fw = ((iw as f64 * scale).round() as usize).clamp(1, w);
    let fh = ((ih as f64 * scale).round() as usize).clamp(1, h);
    let mut data = vec![BACKGROUND; w * h * 3];
    let axis = |n: usize, src: usize, dst: usize| {
        let p = ((n as f64 + 0.5) * src as f64 / dst as f64 - 0.5).clamp(0., (src - 1) as f64);
        (p as usize, (p as usize + 1).min(src - 1), p.fract())
    };
    let color = |x: usize, y: usize, channel: usize| {
        let pixel = &input.data[(x + y * iw) * input.channels..];
        let alpha = if input.channels == 4 {
            pixel[3] as f64 / 255.
        } else {
            1.
        };
        pixel[channel] as f64 * alpha + BACKGROUND as f64 * (1. - alpha)
    };
    for y in 0..fh {
        checkpoint(cancel)?;
        let (y0, y1, b) = axis(y, ih, fh);
        for x in 0..fw {
            let (x0, x1, a) = axis(x, iw, fw);
            let offset = ((y + (h - fh) / 2) * w + x + (w - fw) / 2) * 3;
            for c in 0..3 {
                let top = color(x0, y0, c) * (1. - a) + color(x1, y0, c) * a;
                let bottom = color(x0, y1, c) * (1. - a) + color(x1, y1, c) * a;
                data[offset + c] = (top * (1. - b) + bottom * b).round() as u8;
            }
        }
    }
    Ok(Image {
        width,
        height,
        channels: 3,
        data,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Vec<u8> {
        let mut buf = vec![];
        let mut encoder = png::Encoder::new(&mut buf, 128, 64);
        encoder.set_color(png::ColorType::Rgba);
        encoder
            .add_text_chunk("Description".into(), "private-fixture".into())
            .unwrap();
        let data: Vec<u8> = (0..128 * 64)
            .flat_map(|i| {
                if i % 128 < 32 {
                    [12, 34, 56, 0]
                } else {
                    [i as u8, 80, 165, 255]
                }
            })
            .collect();
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&data)
            .unwrap();
        buf
    }

    #[test]
    fn guidance_hashes_original_and_stages_only_visible_pixels() {
        let source = fixture();
        let request = ImageRequest {
            width: 128,
            height: 128,
            ..Default::default()
        };
        let guide = Reference::prepare(&request, &source, &AtomicBool::new(false)).unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let mut cmd = Command::new("unused");
        let file = guide.attach(tmp.path(), &mut cmd).unwrap();
        let staged = std::fs::read(file.path()).unwrap();
        let image = Image::decode(&staged).unwrap();
        assert_eq!((image.width, image.height, image.channels), (128, 128, 3));
        assert_eq!(&image.data[..128 * 32 * 3], vec![BACKGROUND; 128 * 32 * 3]);
        assert_eq!(
            &image.data[128 * 32 * 3..128 * 32 * 3 + 3],
            &[BACKGROUND; 3]
        );
        assert_eq!(
            &image.data[(128 * 32 + 32) * 3..(128 * 32 + 33) * 3],
            &[32, 80, 165]
        );
        assert!(!staged.windows(15).any(|s| s == b"private-fixture"));
        assert!(guide.check_output(&image, "different-sha").is_err());
        let mut p = serde_json::json!({});
        guide.record(&mut p);
        assert_eq!(
            p["reference_sha256"],
            format!("{:x}", Sha256::digest(&source))
        );
        assert_eq!(p["reference_strength"], 0.55);
        drop(file);
        assert_eq!(tmp.path().read_dir().unwrap().count(), 0);
    }

    #[test]
    fn rejects_truncated_appended_blank_or_cancelled_input() {
        let request = ImageRequest::default();
        let png = fixture();
        let cancel = AtomicBool::new(false);
        let blank = Image {
            width: 64,
            height: 64,
            channels: 3,
            data: vec![255; 64 * 64 * 3],
        }
        .encode()
        .unwrap();
        let doubled = [png.as_slice(), png.as_slice()].concat();
        for input in [&png[..20], doubled.as_slice(), blank.as_slice()] {
            assert!(Reference::prepare(&request, input, &cancel).is_err());
        }
        assert!(Reference::prepare(&request, &png, &AtomicBool::new(true)).is_err());
        assert!(Reference::prepare(
            &ImageRequest {
                steps: 1,
                ..request
            },
            &png,
            &cancel
        )
        .is_err());
    }
}
