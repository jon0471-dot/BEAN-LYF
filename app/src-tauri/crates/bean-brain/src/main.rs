//! Offline operator CLI. No network access, shell commands or automatic promotion.
use anyhow::{bail, ensure, Result};
use bean_brain::{ngram, Brain, Mode, Purpose};
use std::{env, fs, io::Read, path::Path, sync::atomic::AtomicBool};
fn bounded(path: &str, max: u64) -> Result<Vec<u8>> {
    let p = Path::new(path);
    ensure!(p.symlink_metadata()?.is_file(), "expected a regular file");
    let mut bytes = Vec::new();
    fs::File::open(p)?.take(max + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= max, "input exceeds budget");
    Ok(bytes)
}
fn purpose(s: &str) -> Result<Purpose> {
    Ok(serde_json::from_value(s.into())?)
}
fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    let cancel = AtomicBool::new(false);
    match args.as_slice() {
        [op, manifest,dataset,output,order,tag] if op=="train-ngram"=>{
            let source=ngram::read_manifest(Path::new(manifest))?;
            println!("{}",ngram::train(&source,Path::new(dataset),Path::new(output),order.parse()?,purpose(tag)?,&cancel)?);
            return Ok(());
        }
        [op,dataset,checkpoint] if op=="evaluate-ngram"=>{
            let model=ngram::Model::load(Path::new(checkpoint))?;
            println!("{}",serde_json::to_string(&model.evaluate(Path::new(dataset),&cancel)?)?);
            return Ok(());
        }
        [op,checkpoint,prompt,limit,seed] if op=="generate-ngram"=>{
            let model=ngram::Model::load(Path::new(checkpoint))?;
            println!("{}",model.generate(prompt,limit.parse()?,seed.parse()?,&cancel)?);
            return Ok(());
        }
        [op,..] if op.ends_with("-ngram")=>bail!("train-ngram MANIFEST DATASET OUTPUT ORDER PURPOSE | evaluate-ngram DATASET CHECKPOINT | generate-ngram CHECKPOINT PROMPT LIMIT SEED"),
        _=>()
    }
    let [db, op, rest @ ..] = args.as_slice() else {
        bail!("bean-brain DB stats|search|import|train-router|promote|rollback")
    };
    let mut brain = Brain::open(Path::new(db))?;
    match (op.as_str(), rest) {
        ("stats", []) => {
            let (total, reviewed) = brain.counts()?;
            println!("{reviewed} searchable / {total} preserved");
        }
        ("search", [owner, query]) => println!(
            "{}",
            serde_json::to_string_pretty(&brain.search(query, owner, Mode::Hybrid, 10)?)?
        ),
        ("import", [registry, batch]) => println!(
            "{} admitted",
            brain.import(
                &serde_json::from_slice(&bounded(registry, 8192)?)?,
                &bounded(batch, 16 * 1024 * 1024)?
            )?
        ),
        ("train-router", [p]) => println!(
            "{}",
            serde_json::to_string(&brain.train_router(purpose(p)?, &AtomicBool::new(false))?)?
        ),
        ("promote", [p, id, min]) => brain.promote(purpose(p)?, id, min.parse()?)?,
        ("rollback", [p, id]) => brain.rollback(purpose(p)?, id)?,
        _ => bail!("invalid operation or argument count"),
    }
    Ok(())
}
