# Local n-gram training

The Rust `bean-brain` operator CLI can train and evaluate a small count-based model from scratch. The result is an isolated candidate. These commands do not change specialist weights, register a production route, update the knowledge index or automatically promote a checkpoint.

## Prepare the data

Use a local UTF-8 JSONL file. Every line needs exactly a nonempty `text` string and a `split` set to `train` or `validation`. Provide both splits. The trainer rejects examples whose token sequences appear in both splits. Vocabulary and transition counts use training rows only. Validation reports perplexity with additive smoothing of 0.1 and counts each end-of-sequence token.

Supply a separate operator-reviewed source manifest using the same fields as the knowledge importer. Set `dataset`, `version`, `host`, `reviewer`, `license` and the lowercase `sha256` of the exact JSONL bytes. The allowed identifiers are CC0-1.0, CC-BY-4.0, MIT and Apache-2.0. The manifest pins the input. The operator still verifies training rights, consent and attribution. Never feed the quarantined knowledge batches directly to training.

## Run offline

After dependencies are cached, run these commands from the Rust workspace with the inputs in its current directory. Choose a fresh output path on a local filesystem supporting hard links.

```powershell
cargo run --offline --locked -p bean-brain -- train-ngram source.json corpus.jsonl candidate.json 3 shared_capability
cargo run --offline --locked -p bean-brain -- evaluate-ngram corpus.jsonl candidate.json
cargo run --offline --locked -p bean-brain -- generate-ngram candidate.json "green" 32 3
```

Training accepts orders 1–5 and a purpose of `lifeform_creation`, `autonomous_user_work` or `shared_capability`. Keep the emitted JSON report with its source details, purpose, validation score and hashes. Evaluation requires the exact original dataset. Generation takes prompt, token limit and unsigned 64-bit seed. A missing context or a sampled end token terminates output, possibly immediately.

## Bounds and compatibility

- The manifest limit is 8 KiB. Input and checkpoint limits are 16 MiB each. The trainer accepts up to 100,000 examples, 65,536 bytes per line, 32,768 characters per example and 100,000 distinct transitions. A 128 MiB estimate limits training allocations. Actual process memory usage may differ.
- Generation accepts up to 4,096 tokens and 64 KiB of output. The Rust API supports cooperative cancellation. A complete checkpoint is written, synchronized and read back before exclusive publication. Existing files are preserved.
- The JSON envelope uses the historical schema 1 `small_statistical_ngram` payload. The canonical payload hash differs from the file hash and is checked on load. Version derivation and seeded sampling match the Python baseline. Native checkpoints use compact JSON, so full file hashes can differ from Python serialization. The adapter expects sorted, unique transitions and vocabulary as written by the existing Python trainer.
- `cargo test -p bean-brain --offline --locked` checks the legacy version, checksum, seeded continuations, held-out perplexity, rejection of mixed splits, malformed examples, unsupported licenses, cancellation, overwrite prevention and tampering.
