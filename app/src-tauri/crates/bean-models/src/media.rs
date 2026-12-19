//! Explicit deterministic media tools. Neither operation grants model inference status.
use crate::{
    artwork::{folder, Image},
    checkpoint,
    registry::{check_path, reserve},
    runner::{command, run, Input},
    Adapter, Registry, Result,
};
use std::{fmt::Write, fs, sync::atomic::AtomicBool};

impl Registry {
    /// Three seconds of slow camera motion over a previously approved still.
    pub fn render_motion(&self, png: &[u8], cancel: &AtomicBool) -> Result<Vec<u8>> {
        Jazmii(self).infer(png, cancel)
    }

    /// Build a bounded 64x64 OBJ surface with luminance as height. The output is
    /// a relief, with no reconstruction of geometry hidden behind the character.
    pub fn relief_mesh(&self, png: &[u8], cancel: &AtomicBool) -> Result<Vec<u8>> {
        Niiki.infer(png, cancel)
    }
}

struct Jazmii<'a>(&'a Registry);
struct Niiki;

impl Adapter<&[u8]> for Jazmii<'_> {
    type Output = Vec<u8>;
    fn infer(&self, png: &[u8], cancel: &AtomicBool) -> Result<Vec<u8>> {
        let _slot = reserve(200_000_000, cancel)?;
        let image = Image::decode(png)?;
        let _runtime = self.0.ffmpeg.verify(cancel)?;
        let root = self.0.ai_dir.join("platform/assets");
        folder(&root)?;
        let work = tempfile::tempdir_in(&root).map_err(|_| "Could not prepare motion export")?;
        fs::write(work.path().join("image.png"), image.encode()?)
            .map_err(|_| "Could not stage approved image")?;
        let mut cmd = command(&self.0.ffmpeg.path);
        let filter = format!("zoompan=z='1+on*0.0015':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=72:s={}x{}:fps=24,format=yuv420p",image.width & !1,image.height & !1);
        cmd.current_dir(work.path()).args([
            "-hide_banner",
            "-v",
            "error",
            "-nostdin",
            "-protocol_whitelist",
            "file",
            "-f",
            "image2",
            "-i",
            "image.png",
            "-an",
            "-vf",
            &filter,
            "-frames:v",
            "72",
            "-c:v",
            "libx264",
            "-threads",
            "2",
            "-movflags",
            "+faststart",
            "clip.mp4",
        ]);
        run(cmd, Input::Empty, cancel, 60, |_| Ok(()))?;
        let output = work.path().join("clip.mp4");
        check_path(&output)?;
        if !output
            .metadata()
            .is_ok_and(|m| m.is_file() && (200..=32_000_000).contains(&m.len()))
        {
            return Err("Motion export size out of bounds".into());
        }
        let mut verify = command(&self.0.ffmpeg.path);
        verify.current_dir(work.path()).args([
            "-nostdin",
            "-xerror",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-i",
            "clip.mp4",
            "-map",
            "0:v:0",
            "-progress",
            "pipe:1",
            "-f",
            "null",
            "-",
        ]);
        let mut progress = Vec::new();
        run(verify, Input::Empty, cancel, 60, |bytes| {
            progress.extend_from_slice(bytes);
            Ok(())
        })?;
        if !String::from_utf8_lossy(&progress)
            .lines()
            .any(|l| l.trim() == "frame=72")
        {
            return Err("Motion output failed frame-count verification".into());
        }
        fs::read(output).map_err(|_| "Could not read verified motion export".into())
    }
}
impl Adapter<&[u8]> for Niiki {
    type Output = Vec<u8>;
    fn infer(&self, png: &[u8], cancel: &AtomicBool) -> Result<Vec<u8>> {
        checkpoint(cancel)?;
        let image = Image::decode(png)?;
        let mut obj = String::from("# BEAN LYF luminance relief\no Relief\n");
        let aspect = image.width as f32 / image.height as f32;
        for y in 0..64 {
            checkpoint(cancel)?;
            for x in 0..64 {
                let px = x * (image.width - 1) / 63;
                let py = y * (image.height - 1) / 63;
                let offset = (py * image.width + px) as usize * image.channels;
                let rgb = &image.data[offset..offset + image.channels];
                let alpha = *rgb.get(3).unwrap_or(&255) as f32 / 255.;
                let z = (0.2126 * rgb[0] as f32 + 0.7152 * rgb[1] as f32 + 0.0722 * rgb[2] as f32)
                    * alpha
                    / 1020.;
                writeln!(
                    obj,
                    "v {:.6} {:.6} {:.6}",
                    (x as f32 / 63. - 0.5) * aspect,
                    0.5 - y as f32 / 63.,
                    z
                )
                .map_err(|_| "Cannot encode mesh vertex")?;
            }
        }
        for y in 0..63 {
            checkpoint(cancel)?;
            for x in 0..63 {
                let i = 1 + y * 64 + x;
                writeln!(
                    obj,
                    "f {} {} {}\nf {} {} {}",
                    i,
                    i + 64,
                    i + 65,
                    i,
                    i + 65,
                    i + 1
                )
                .map_err(|_| "Cannot encode mesh face")?;
            }
        }
        Ok(obj.into_bytes())
    }
}
