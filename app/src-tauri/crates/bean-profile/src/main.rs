use anyhow::{bail, Result};
use std::path::Path;

fn main() -> Result<()> {
    let args = std::env::args_os().skip(1).collect::<Vec<_>>();
    let receipt = match args.as_slice() {
        [op, source, parent] if op == "backup" => {
            bean_profile::backup(Path::new(source), Path::new(parent))?
        }
        [op, source, digest] if op == "verify" => {
            bean_profile::verify(Path::new(source), digest.to_str().unwrap_or_default())?
        }
        [op, source, parent, digest] if op == "restore" => bean_profile::restore(
            Path::new(source),
            Path::new(parent),
            digest.to_str().unwrap_or_default(),
        )?,
        _ => bail!(
            "Close BEAN LYF before copying. Use existing absolute local folders.\n\
             bean-profile backup PROFILE OUTPUT_PARENT\n\
             bean-profile verify BACKUP MANIFEST_SHA256\n\
             bean-profile restore BACKUP OUTPUT_PARENT MANIFEST_SHA256"
        ),
    };
    println!("{}", serde_json::to_string(&receipt)?);
    Ok(())
}
