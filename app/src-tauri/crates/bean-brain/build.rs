use std::{env, fs, path::PathBuf};

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../..");
    let batches = root.join("knowledge/data_batches");
    println!("cargo:rerun-if-changed={}", batches.display());
    let mut files: Vec<_> = fs::read_dir(batches)
        .unwrap()
        .map(|p| p.unwrap().path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "jsonl"))
        .collect();
    files.sort();
    files.insert(0, root.join("bean_ai/data/knowledge_seed_v1.jsonl"));
    let mut manifest = String::from("&[\n");
    for file in files {
        println!("cargo:rerun-if-changed={}", file.display());
        let name = file.file_name().unwrap().to_str().unwrap();
        manifest.push_str(&format!("({name:?},include_str!({file:?})),\n"));
    }
    manifest.push(']');
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("sources.rs"),
        manifest,
    )
    .unwrap();
}
