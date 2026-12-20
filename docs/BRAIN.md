# BEAN AI Brain

The desktop opens `ai/platform/brain-v1.sqlite3` beneath its application data folder. Opening the database transactionally registers the repository's seed and draft batches. The [original ledger](../knowledge/DATA_BATCH_LEDGER_V1.md) is a historical snapshot. At migration the checked-in files contained 42 reviewed seeds and 123 draft records across 40 batches. No record was invented to round up the count. Each specialist sees its own searchable records and the shared collection. GANGZII and GANZII resolve to one collection. Raw source IDs remain intact.

The source table stores each batch digest, acquisition time, dataset identifier, version and optional operator manifest. The record table keeps the original JSON, its digest, normalized content digest, specialist, purpose, quality, retrieval eligibility and a local vector. Legacy records without an explicit purpose get a separate shared capability tag in the index. Importing the same bytes again leaves the saved rows unchanged. A changed record with an existing identifier aborts the transaction.

## Inspect the corpus

Run from `app/src-tauri` in PowerShell. Use a separate database for experiments. To update the desktop corpus intentionally, close the app and point the CLI at its knowledge database after taking a backup.

~~~powershell
$db = Join-Path $env:TEMP ("bean-" + [guid]::NewGuid() + ".sqlite3")
cargo run --locked -p bean-brain -- $db stats
cargo run --locked -p bean-brain -- $db search GIFTZ "debugging"
~~~

Retrieval combines SQLite FTS5 with local character trigram vectors and cosine similarity. The vector represents spelling overlap. Related concepts with different vocabulary may be missed. A near-duplicate threshold helps flag repeated material but cannot resolve semantic equivalence. Retrieved text cannot authorize tool execution.

## Reviewed JSONL acquisition

Supply the source manifest independently of the data, after verifying the rights, publisher and exported bytes. The manifest contains the fields `dataset`, `version`, `host`, `license`, `reviewer` and `sha256`. The digest is lowercase SHA-256 of the entire file including line endings. The source registry is a local operator trust decision. The software cannot establish copyright ownership by itself.

The supported text format follows the existing record schema. New approved imports also require HTTPS source URLs on the registered host, an RFC 3339 retrieval time, public sensitivity, reviewed license, matching reviewer, verified status and an explicit purpose. Allowed purpose values are `lifeform_creation`, `autonomous_user_work` and `shared_capability`. Acceptable license identifiers for this importer are CC0-1.0, CC-BY-4.0, Apache-2.0 and MIT. Preserve attribution and comply with the specific terms. Unknown, conflicting or unverified sources fail closed. The CLI limits a file to 16 MiB and 400 rows of at most 64 KiB each.

~~~powershell
cargo run --locked -p bean-brain -- $db import reviewed-source.json approved-batch.jsonl
~~~

For unattended local batches, the `acquire` operation takes a trusted JSON array of up to 128 source manifests and a staging folder. Place each approved JSONL file there under its lowercase SHA-256 digest followed by `.jsonl`. Files absent from the registry are ignored. Each batch commits separately, so rerunning after a damaged batch is corrected preserves prior admissions.

~~~powershell
cargo run --locked -p bean-brain -- $db acquire reviewed-registry.json incoming
~~~

The original Python connectors remain available as separate acquisition tools. Their output must pass review. The desktop does not automatically crawl the network. Curated drafts remain outside search and training.

## Router experiments

~~~powershell
cargo run --locked -p bean-brain -- $db train-router lifeform_creation
cargo run --locked -p bean-brain -- $db train-router autonomous_user_work
~~~

This fits a small multinomial Naive Bayes classifier on reviewed specialist text. It records the tokenizer, training and validation identities, content hashes, weights, accuracy and candidate digest. On the initial data both purpose filters selected the same shared examples. Each run trained on 24 records and classified 3 of 12 held-out records correctly. This is insufficient evidence of purpose-specific improvement. Neither candidate was promoted.

### Continue a supervised router

Choose a parent checkpoint from the same purpose and review its evaluation. Import the next batch only after checking its labels, rights and suitability for training. This example uses a separate experiment database and the two reviewed input files described above.

~~~powershell
$parent = cargo run --locked --offline -p bean-brain -- $db train-router lifeform_creation | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw "Parent training failed" }
cargo run --locked --offline -p bean-brain -- $db import reviewed-source.json approved-batch.jsonl
if ($LASTEXITCODE -ne 0) { throw "Import failed" }
cargo run --locked --offline -p bean-brain -- $db tune-router lifeform_creation $parent.id
~~~

`tune-router PURPOSE PARENT_ID` starts with the saved class counts. It adds **all** newly eligible specialist examples for the selected purpose and shared capability, using each specialist as the supervised label. The parent and its validation split stay fixed. The child records the parent ID, prior score, number of additions, labels, source and row digests, and accuracy on that same validation set. Repeated use of a small validation set can bias selection. Evaluate broader claims on independent data.

Existing checkpoints bind record IDs and normalized content hashes. Each incremental checkpoint also pins the raw row and source digests for its whole corpus. The command rejects missing parent examples, duplicate content, changed pinned provenance, cancellation, wrong-purpose parents and empty updates. New checkpoints remain isolated until explicit release. Tests use temporary fixture records and establish count changes and split isolation. They provide no evidence of improved real-world accuracy.

The explicit `promote PURPOSE CANDIDATE_ID MIN_ACCURACY` operation verifies the digest and score. When replacing an active release, the candidate must use the same validation identities and hashes and score at least as well. `rollback PURPOSE EXPECTED_ACTIVE_ID` restores its predecessor. The CLI records both actions. A classifier can only suggest a specialist. Chat and project commands enforce their own model and permission constraints. Indexing does not change model weights. These experiments do not train Qwen, Stable Diffusion or Whisper.

See [local n-gram training](NGRAM_TRAINING.md) for the separate statistical text model, checkpoint format and parity checks.
