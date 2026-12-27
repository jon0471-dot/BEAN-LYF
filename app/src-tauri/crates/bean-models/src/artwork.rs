use crate::{
    checkpoint,
    registry::{check_path, reserve},
    runner::{command, run, Input},
    Adapter, Registry, Result,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Write},
    path::Path,
    sync::atomic::AtomicBool,
    time::{SystemTime, UNIX_EPOCH},
};

mod reference;
use reference::Reference;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct ImageRequest {
    pub companion_id: String,
    pub name: String,
    pub appearance: String,
    pub style: String,
    pub width: u32,
    pub height: u32,
    pub steps: u32,
    pub seed: u32,
}
impl Default for ImageRequest {
    fn default() -> Self {
        Self {
            companion_id: String::new(),
            name: String::new(),
            appearance: String::new(),
            style: "friendly illustrated creature portrait".into(),
            width: 512,
            height: 512,
            steps: 20,
            seed: 42,
        }
    }
}
impl ImageRequest {
    pub fn validate(&self) -> Result<()> {
        let valid_id = self
            .companion_id
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
            && self.companion_id.len() <= 96
            && self
                .companion_id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c));
        let valid_description = [
            (&self.name, 48),
            (&self.appearance, 1200),
            (&self.style, 120),
        ]
        .iter()
        .all(|(s, n)| !s.trim().is_empty() && !s.contains('\0') && s.chars().count() <= *n);
        if !valid_id || !valid_description || self.prompt().len() > 4096 {
            return Err("Invalid companion, appearance or style".into());
        }
        if ![self.width, self.height]
            .iter()
            .all(|n| (64..=1024).contains(n) && n % 64 == 0)
            || !(1..=50).contains(&self.steps)
            || self.seed > i32::MAX as u32
        {
            return Err(
                "Use 64–1024 pixels in steps of 64, 1–50 steps and a positive 31-bit seed or zero"
                    .into(),
            );
        }
        Ok(())
    }
    fn prompt(&self) -> String {
        format!(
            "Portrait of a creature named {}. Appearance: {}. Style: {}.",
            self.name.trim(),
            self.appearance.trim(),
            self.style.trim()
        )
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Asset {
    pub asset_id: String,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u64,
}

pub(crate) struct Image {
    pub width: u32,
    pub height: u32,
    pub channels: usize,
    pub data: Vec<u8>,
}

impl Image {
    pub fn decode(bytes: &[u8]) -> Result<Self> {
        if bytes.len() > 16 * 1024 * 1024 {
            return Err("PNG exceeds 16 MiB".into());
        }
        let mut decoder = png::Decoder::new(Cursor::new(bytes));
        decoder.set_ignore_text_chunk(true);
        decoder.set_ignore_iccp_chunk(true);
        decoder.set_limits(png::Limits {
            bytes: 16 * 1024 * 1024,
        });
        let mut reader = decoder.read_info().map_err(|_| "Invalid PNG header")?;
        let info = reader.info();
        if !(64..=1024).contains(&info.width)
            || !(64..=1024).contains(&info.height)
            || info.bit_depth != png::BitDepth::Eight
            || info.animation_control.is_some()
            || !matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba)
        {
            return Err("Expected a static RGB or RGBA PNG within 64..1024 pixels".into());
        }
        let mut data = vec![0; reader.output_buffer_size()];
        let output = reader
            .next_frame(&mut data)
            .map_err(|_| "Invalid PNG data")?;
        reader.finish().map_err(|_| "Incomplete PNG")?;
        Ok(Self {
            data,
            width: output.width,
            height: output.height,
            channels: output.color_type.samples(),
        })
    }

    fn contrast(&self) -> f64 {
        let mut sum = [0.; 3];
        let mut squares = [0.; 3];
        let mut count = 0.;
        for rgb in self.data.chunks_exact(self.channels) {
            if rgb.get(3) == Some(&0) {
                continue;
            }
            count += 1.;
            for channel in 0..3 {
                let sample = f64::from(rgb[channel]);
                sum[channel] += sample;
                squares[channel] += sample * sample;
            }
        }
        if count == 0. {
            return 0.;
        }
        (0..3)
            .map(|c| {
                (squares[c] / count - (sum[c] / count).powi(2))
                    .max(0.)
                    .sqrt()
            })
            .fold(0., f64::max)
    }

    // Re-encode only decoded pixels. Never forward arbitrary ancillary chunks to a codec.
    pub fn encode(&self) -> Result<Vec<u8>> {
        let mut png = Vec::new();
        let mut encoder = png::Encoder::new(&mut png, self.width, self.height);
        encoder.set_color(if self.channels == 3 {
            png::ColorType::Rgb
        } else {
            png::ColorType::Rgba
        });
        encoder.set_depth(png::BitDepth::Eight);
        {
            let mut writer = encoder.write_header().map_err(|_| "PNG header failed")?;
            writer
                .write_image_data(&self.data)
                .map_err(|_| "PNG encoding failed")?;
            writer.finish().map_err(|_| "PNG finalization failed")?;
        }
        Ok(png)
    }
}

pub(crate) fn folder(root: &Path) -> Result<()> {
    check_path(root)?;
    fs::create_dir_all(root).map_err(|_| "Cannot create private media folder")?;
    check_path(root)
}

fn publish(path: &Path, bytes: &[u8]) -> Result<()> {
    check_path(path)?;
    if path
        .try_exists()
        .map_err(|_| "Cannot inspect existing artwork")?
    {
        if path.is_file()
            && path.metadata().is_ok_and(|m| m.len() == bytes.len() as u64)
            && fs::read(path).is_ok_and(|b| b == bytes)
        {
            return Ok(());
        }
        return Err(
            "Artwork already exists with different data. Change the seed and try again".into(),
        );
    }
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("Invalid asset path")?)
        .map_err(|_| "Could not create temporary artwork")?;
    temp.write_all(bytes)
        .map_err(|_| "Could not write artwork")?;
    temp.persist_noclobber(path)
        .map_err(|_| "Could not publish new artwork")?;
    Ok(())
}

// Repeating an identical request can produce identical PNG bytes. Reuse the first
// timestamp only if all identity and provenance fields still match. Never overwrite.
fn manifest_bytes(sidecar: &Path, expected: &serde_json::Value) -> Result<Vec<u8>> {
    check_path(sidecar)?;
    if sidecar
        .try_exists()
        .map_err(|_| "Cannot check artwork provenance")?
    {
        if !sidecar
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 8192)
        {
            return Err("Invalid artwork sidecar".into());
        }
        let bytes = fs::read(sidecar).map_err(|_| "Cannot read previous artwork provenance")?;
        let existing: serde_json::Value =
            serde_json::from_slice(&bytes).map_err(|_| "Invalid artwork provenance")?;
        let timestamp = &existing["provenance"]["generated_unix"];
        if timestamp
            .as_f64()
            .is_some_and(|time| time > 0. && time.is_finite())
        {
            let mut with_original_time = expected.clone();
            with_original_time["provenance"]["generated_unix"] = timestamp.clone();
            if existing == with_original_time {
                return Ok(bytes);
            }
        }
        return Err("Another request already owns this image. Change the seed and retry".into());
    }
    serde_json::to_vec(expected).map_err(|_| "Cannot encode artwork metadata".into())
}

struct Laxii<'a>(&'a Registry);
impl Registry {
    pub fn image(&self, request: &ImageRequest, cancel: &AtomicBool) -> Result<Asset> {
        Laxii(self).infer(request, cancel)
    }

    /// Return a bounded, decoded and re-encoded preview for an unsaved pet.
    /// The generation work directory is temporary. No gallery asset is created.
    pub fn image_preview(&self, request: &ImageRequest, cancel: &AtomicBool) -> Result<Vec<u8>> {
        self.image_preview_with_reference(request, None, cancel)
    }

    /// Optional guidance must come from the single-use reference command.
    /// Both preview paths stop after rendering and never publish provenance or assets.
    pub fn image_preview_with_reference(
        &self,
        request: &ImageRequest,
        source: Option<&[u8]>,
        cancel: &AtomicBool,
    ) -> Result<Vec<u8>> {
        if request.width > 512 || request.height > 512 {
            return Err("Preview dimensions exceed 512 pixels".into());
        }
        let (bytes, _) = Laxii(self).render(request, source, cancel)?;
        checkpoint(cancel)?;
        self.proof("LAXII", true);
        Ok(bytes)
    }

    /// Only for an explicitly authorized, user-selected PNG. The adapter never
    /// receives a user-supplied path. The result still requires owner review.
    pub fn image_from_reference(
        &self,
        request: &ImageRequest,
        png: &[u8],
        cancel: &AtomicBool,
    ) -> Result<Asset> {
        Laxii(self).generate(request, Some(png), cancel)
    }
}
impl Adapter<&ImageRequest> for Laxii<'_> {
    type Output = Asset;
    fn infer(&self, request: &ImageRequest, cancel: &AtomicBool) -> Result<Asset> {
        self.generate(request, None, cancel)
    }
}

impl Laxii<'_> {
    fn render(
        &self,
        request: &ImageRequest,
        source: Option<&[u8]>,
        cancel: &AtomicBool,
    ) -> Result<(Vec<u8>, Option<Reference>)> {
        request.validate()?;
        let reg = self.0;
        let _slot = reserve(3_000_000_000, cancel)?;
        reg.proof("LAXII", false);
        let reference = source
            .map(|png| Reference::prepare(request, png, cancel))
            .transpose()?;
        let _weights = reg.sd.verify(cancel)?;
        let _runtime = reg.sd_cli.verify(cancel)?;
        let output = reg.ai_dir.join("platform/assets/generated/laxii");
        folder(&output)?;
        let work =
            tempfile::tempdir_in(&output).map_err(|_| "Cannot create private generation folder")?;
        let path = work.path().join("result.png");
        let prompt = request.prompt();
        fs::write(work.path().join("brief.txt"), &prompt)
            .map_err(|_| "Cannot write image request")?;
        let mut cmd = command(&reg.sd_cli.path);
        cmd.current_dir(work.path())
            .arg("-m")
            .arg(&reg.sd.path)
            .args([
                "--prompt-file",
                "brief.txt",
                "-o",
                "result.png",
                "-n",
                "text, caption, watermark, blurry, duplicated, cropped, low quality",
                "--sampling-method",
                "euler_a",
                "--steps",
                &request.steps.to_string(),
                "--cfg-scale",
                "7.0",
                "-s",
                &request.seed.to_string(),
                "-W",
                &request.width.to_string(),
                "-H",
                &request.height.to_string(),
            ]);
        if reg.low_memory {
            cmd.args(["--backend", "cpu", "-t", "2"]);
        }
        let staged = reference
            .as_ref()
            .map(|guide| guide.attach(work.path(), &mut cmd))
            .transpose()?;
        let result = run(cmd, Input::Empty, cancel, 420, |_| Ok(()));
        if let Some(file) = staged {
            file.close()
                .map_err(|_| "Could not remove temporary reference")?;
        }
        result?;
        check_path(&path)?;
        if !path
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 16 * 1024 * 1024)
        {
            return Err("Missing or oversized generated image".into());
        }
        let image = Image::decode(&fs::read(&path).map_err(|_| "Missing generated image")?)?;
        if (image.width, image.height) != (request.width, request.height) || image.contrast() < 2. {
            return Err("The generated image is blank or has incorrect dimensions".into());
        }
        let bytes = image.encode()?;
        if let Some(guide) = &reference {
            guide.check_output(&image, &format!("{:x}", Sha256::digest(&bytes)))?;
        }
        Ok((bytes, reference))
    }

    fn generate(
        &self,
        request: &ImageRequest,
        source: Option<&[u8]>,
        cancel: &AtomicBool,
    ) -> Result<Asset> {
        let (bytes, reference) = self.render(request, source, cancel)?;
        let reg = self.0;
        let output = reg.ai_dir.join("platform/assets/generated/laxii");
        folder(&output)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let asset = Asset {
            asset_id: hash.clone(),
            sha256: hash.clone(),
            width: request.width,
            height: request.height,
            size_bytes: bytes.len() as u64,
        };
        let when = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| "Invalid system clock")?
            .as_secs_f64();
        let mut record = serde_json::to_value(&asset).map_err(|_| "Invalid generated asset")?;
        record["origin"] = "generated-unapproved".into();
        record["relative_path"] = format!("generated/laxii/{hash}.png").into();
        record["provenance"] = serde_json::json!({
            "prompt": request.prompt(), "model_id": reg.sd.pin.id, "model_version": reg.sd.pin.version,
            "model_sha256": reg.sd.pin.hash, "runtime_revision": reg.sd_cli.pin.version,
            "seed": request.seed, "steps": request.steps, "generated_unix": when,
            "brief_companion_id": request.companion_id,
        });
        if let Some(guide) = reference {
            guide.record(&mut record["provenance"]);
        }
        let sidecar = output.join(format!("{hash}.json"));
        let manifest = manifest_bytes(&sidecar, &record)?;
        if manifest.len() > 8192 {
            return Err("Artwork metadata exceeds 8 KiB".into());
        }
        checkpoint(cancel)?;
        publish(&output.join(format!("{hash}.png")), &bytes)?;
        publish(&sidecar, &manifest)?;
        reg.proof("LAXII", true);
        Ok(asset)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brief_defaults_and_invalid_values() {
        let mut request: ImageRequest = serde_json::from_str(
            r#"{"name":"Pip","appearance":"green fox","companion_id":"local-1"}"#,
        )
        .unwrap();
        assert_eq!(request.width, 512);
        request.validate().unwrap();
        request.width = 511;
        assert!(request.validate().is_err());
        request.width = 512;
        request.companion_id = "../other".into();
        assert!(request.validate().is_err());
        assert!(serde_json::from_str::<ImageRequest>(r#"{"path":"some.png"}"#).is_err());
    }
    #[test]
    fn guided_preview_rejects_oversize_and_cancellation_before_rendering() {
        let tmp = tempfile::tempdir().unwrap();
        let registry = Registry::discover(tmp.path());
        let mut request = ImageRequest {
            companion_id: "studio-draft".into(),
            name: "Pip".into(),
            appearance: "Green fox".into(),
            width: 576,
            ..Default::default()
        };
        let preview = |r: &ImageRequest, cancelled| {
            registry.image_preview_with_reference(r, Some(b"unused"), &AtomicBool::new(cancelled))
        };
        assert_eq!(
            preview(&request, false).unwrap_err(),
            "Preview dimensions exceed 512 pixels"
        );
        request.width = 512;
        assert_eq!(preview(&request, true).unwrap_err(), "Stopped by user");
        assert!(!tmp.path().join("platform/assets/generated/laxii").exists());
    }

    #[test]
    fn identical_output_reuses_first_provenance_only_for_original_owner() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("asset.json");
        let mut metadata =
            serde_json::json!({"provenance":{"brief_companion_id":"first","generated_unix":1.5}});
        let existing = manifest_bytes(&path, &metadata).unwrap();
        publish(&path, &existing).unwrap();
        metadata["provenance"]["generated_unix"] = 2.5.into();
        assert_eq!(manifest_bytes(&path, &metadata).unwrap(), existing);
        metadata["provenance"]["brief_companion_id"] = "second".into();
        assert!(manifest_bytes(&path, &metadata).is_err());
        assert!(publish(&path, b"new").is_err());
        assert_eq!(fs::read(&path).unwrap(), existing);
    }
    #[test]
    fn png_and_mesh_are_bounded_and_nonempty() {
        let tmp = tempfile::tempdir().unwrap();
        let registry = Registry::discover(tmp.path());
        let mut image = Image {
            width: 64,
            height: 64,
            channels: 3,
            data: vec![0; 64 * 64 * 3],
        };
        assert!(image.contrast() < 2.);
        for (i, byte) in image.data.iter_mut().enumerate() {
            *byte = i as u8;
        }
        let bytes = image.encode().unwrap();
        let decoded = Image::decode(&bytes).unwrap();
        assert!(decoded.contrast() > 20.);
        assert!(Image::decode(&bytes[..50]).is_err());
        assert!(registry
            .relief_mesh(&bytes, &AtomicBool::new(true))
            .is_err());
        let obj = String::from_utf8(
            registry
                .relief_mesh(&bytes, &AtomicBool::new(false))
                .unwrap(),
        )
        .unwrap();
        assert_eq!(obj.lines().filter(|s| s.starts_with("v ")).count(), 4096);
        for face in obj.lines().filter(|s| s.starts_with("f ")) {
            let indices: Vec<_> = face
                .split_whitespace()
                .skip(1)
                .map(|p| p.parse::<usize>().unwrap())
                .collect();
            assert_eq!(indices.len(), 3);
            assert!(indices.iter().all(|i| (1..=4096).contains(i)));
        }
    }
}
