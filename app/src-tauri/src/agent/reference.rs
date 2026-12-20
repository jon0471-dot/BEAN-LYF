//! Reference pixels have a single-use, bounded IPC route. The generic chat
//! gateway cannot pass a file path, reuse a previous upload or infer consent.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use bean_models::ImageRequest;
use tauri::WebviewWindow;
const LIMIT: usize = 4 * 1024 * 1024;
static DECODER: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);

fn decode(encoded: &str, consent: bool) -> Result<Vec<u8>, String> {
    if !consent {
        return Err("Allow the use of this image for this generation.".into());
    }
    if encoded.len() > LIMIT.div_ceil(3) * 4 {
        return Err("Select a PNG up to 4 MiB.".into());
    }
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| "Invalid image encoding.")?;
    if bytes.len() > LIMIT {
        return Err("Select a PNG up to 4 MiB.".into());
    }
    crate::artwork::validate_png(&bytes, None)?;
    Ok(bytes)
}

#[tauri::command]
pub(crate) async fn reference_generate(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    app_state: State<'_, crate::AppState>,
    request: ImageRequest,
    png_base64: String,
    consent: bool,
) -> Result<Value, String> {
    if window.label() != "main" || !consent {
        return Err("Confirm image use on the artwork page.".into());
    }
    request.validate()?;
    {
        let db = app_state
            .connection
            .lock()
            .map_err(|_| "Companion unavailable.")?;
        let exists: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM companions WHERE id=?)",
                [&request.companion_id],
                |row| row.get(0),
            )
            .map_err(|_| "Companion unavailable.")?;
        if !exists {
            return Err("Select an existing companion.".into());
        }
    }
    let permit = DECODER
        .try_acquire()
        .map_err(|_| "Another image is loading.")?;
    let engine = state.engine.clone();
    let tx = state.tx.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        let png = decode(&png_base64, consent)?;
        engine
            .submit(&tx, "image.generate.start", json!(request), Some(png))
            .map_err(|_| "Reference generation unavailable.".into())
    })
    .await
    .map_err(|_| "Reference processing interrupted.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Vec<u8> {
        let mut raw = vec![];
        {
            let mut encoder = png::Encoder::new(&mut raw, 256, 256);
            encoder.set_color(png::ColorType::Rgb);
            encoder.set_depth(png::BitDepth::Eight);
            let mut out = encoder.write_header().unwrap();
            let mut pixels = Vec::new();
            for y in 0..256 {
                for x in 0..256 {
                    pixels.extend(if (x - 128i32).pow(2) + (y - 128i32).pow(2) < 92 * 92 {
                        [55u8, 169, 127]
                    } else {
                        [220, 216, 190]
                    });
                }
            }
            out.write_image_data(&pixels).unwrap();
        }
        raw
    }
    #[test]
    fn rejected_references_never_start_inference() {
        let png = fixture();
        assert!(decode(&STANDARD.encode(&png), false).is_err());
        assert_eq!(decode(&STANDARD.encode(&png), true).unwrap(), png);
        let mut invalid = png.clone();
        invalid[21] ^= 1;
        assert!(decode(&STANDARD.encode(invalid), true).is_err());
        let mut extra = png;
        extra.extend_from_slice(b"extra");
        assert!(decode(&STANDARD.encode(extra), true).is_err());
        assert!(decode(&"a".repeat(LIMIT.div_ceil(3) * 4 + 1), true).is_err());
    }
    #[test]
    #[ignore = "requires local SD 1.5 and sd-cli"]
    fn guided_artwork_is_pending_until_approved() {
        let root = tempfile::tempdir().unwrap();
        let mut db = crate::open_database(root.path()).unwrap();
        let tx = db.transaction().unwrap();
        let companion = crate::collection::adopt(&tx, "kumo", "now").unwrap();
        tx.commit().unwrap();
        let runtime = Runtime::new(root.path()).unwrap();
        let reference = fixture();
        let input = json!({"companion_id":companion,"name":"Kumo","appearance":"Green spherical moss creature on cream background","steps":12,"seed":145});
        let accepted = runtime
            .engine
            .submit(
                &runtime.tx,
                "image.generate.start",
                input,
                Some(reference.clone()),
            )
            .unwrap();
        assert_eq!(accepted["status"], "accepted", "{accepted}");
        let events = super::super::tests::wait(&runtime, "image", accepted["request_id"].clone());
        let id = events.last().unwrap()["asset_id"].as_str().unwrap();
        let state = crate::artwork::state(&mut db, root.path(), &companion).unwrap();
        assert_eq!(state.pending[0].asset_id, id);
        assert!(state.current_asset_id.is_none());
        let directory = root.path().join("ai/platform/assets/generated/laxii");
        let meta: Value =
            serde_json::from_slice(&fs::read(directory.join(format!("{id}.json"))).unwrap())
                .unwrap();
        assert_eq!(
            meta["provenance"]["reference_sha256"],
            bean_brain::digest(&reference)
        );
        assert_eq!(meta["provenance"]["reference_strength"], 0.55);
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 2);
        crate::artwork::approve(&mut db, root.path(), &companion, id, 0, &crate::timestamp())
            .unwrap();
        assert_eq!(
            crate::artwork::current_preview(&db, root.path(), &companion)
                .unwrap()
                .unwrap()
                .asset_id,
            id
        );
    }
}
