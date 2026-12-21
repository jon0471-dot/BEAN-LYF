//! Windows-first, offline specialist adapters. Run on a blocking worker, never the UI thread.
//! Requests carry data only. Model paths, command names, and executable hashes stay in Rust.
mod artwork;
mod draft;
mod media;
mod registry;
mod runner;
mod speech;
mod text;

pub use artwork::{Asset, ImageRequest};
pub use draft::{
    sandbox_check, sandbox_signature, validate_rust_draft, SandboxCheck, SandboxSignature,
};
pub use registry::{Registry, Route};
pub use speech::{MouthShape, Speech, Transcript, Viseme, VoiceSettings};

use std::sync::atomic::{AtomicBool, Ordering};

type Result<T> = std::result::Result<T, String>;

fn checkpoint(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Acquire) {
        Err("Stopped by user".into())
    } else {
        Ok(())
    }
}

/// Adapters accept only their own request type. The desktop decides when a result is approved.
pub trait Adapter<Request> {
    type Output;
    fn infer(&self, request: Request, cancel: &AtomicBool) -> Result<Self::Output>;
}
