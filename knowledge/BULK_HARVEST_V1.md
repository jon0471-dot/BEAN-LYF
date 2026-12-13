# BEAN LYF — Real Bulk Data Harvest v1

**Scope:** actual acquisition of a large, external, reusable knowledge corpus. This is not a synthetic seed generator and does not claim that the dump has already been downloaded or imported.

## First bulk source: Wikidata full JSON dump

Wikidata provides complete JSON entity dumps. Its structured item/property data is released under CC0. The full dump is the appropriate route for a large result set; do not crawl the public search API millions of times.

Official source documentation:

- Dump index and JSON format: https://www.wikidata.org/wiki/Wikidata:Database_download
- Data access guidance: https://www.wikidata.org/wiki/Wikidata:Data_access
- Licensing policy: https://www.wikidata.org/wiki/Wikidata:Licensing
- Current dump endpoint: https://dumps.wikimedia.org/wikidatawiki/entities/latest-all.json.bz2

Wikidata is a community-maintained knowledge graph, not a guarantee that every statement is correct. Records preserve the entity ID, canonical entity URL, source publisher, CC0 license identifier, retrieval time, selected-language label/description, aliases, and a bounded set of structured property/value statements.

## Run a real one-million-record acquisition

Install the repository package in the environment where the local BEAN LYF knowledge database lives:

    python -m pip install -e .

Download the official dump and import at most one million labelled Q/P entities:

    python -m bean_ai.knowledge_bulk --download --max-records 1000000 --languages en,ta --db data/knowledge/knowledge.sqlite3

The same operation is available as:

    bean-knowledge-harvest --download --max-records 1000000 --languages en,ta --db data/knowledge/knowledge.sqlite3

The command downloads the dump to a sources/ folder beside the database, then streams the JSON array through bounded memory and writes records to SQLite in batches. It stops after the requested number of usable entities, and does not load the complete dump into RAM. A failed download leaves a .part file and will attempt a byte-range resume on the next run when the host supports it.

To import a dump that has already been downloaded:

    python -m bean_ai.knowledge_bulk --dump path/to/latest-all.json.bz2 --max-records 1000000 --languages en,ta --db data/knowledge/knowledge.sqlite3

Useful controls:

- --max-records: 1 to 1,000,000 records per run; defaults to 1,000,000.
- --batch-size: SQLite batch size from 1 to 1,000; defaults to 500.
- --languages en,ta: preferred label/description languages. Use --languages all to accept any available language.
- --max-claims 32: maximum structured statements copied into each entity record.
- --max-download-gib 200: hard download ceiling. Increase only after checking available disk space and the actual dump size.
- BEAN_DATA_CONTACT: optional contact string included in the descriptive download User-Agent. Do not use a generic library-only User-Agent for automated Wikimedia dump downloads.

## Trust gate

The default import status is **draft**. Draft records do not appear in normal specialist retrieval.

After an operator has reviewed and approved this exact upstream source and its CC0 reuse policy, the operator may explicitly import as verified:

    python -m bean_ai.knowledge_bulk --download --max-records 1000000 --languages en,ta --db data/knowledge/knowledge.sqlite3 --promote-verified --reviewer "YOUR_REVIEWER_ID"

This option records an operator's source-level approval and the source policy used. It does **not** mean every community-authored statement was independently fact-checked. The agents must still expose provenance, distinguish disputed or stale information, and live-check time-sensitive claims.

## Storage and operational boundaries

- Never commit the compressed dump, extracted corpora, SQLite database, or index files to GitHub.
- Store them under the user's persistent local data directory. The compressed dump and the expanded SQLite/FTS database both consume disk; leave room for SQLite WAL/checkpoint activity and backups.
- The downloader is opt-in. App startup does not launch a full dump download.
- The one-million limit is a per-run ceiling, not a claim that one million records have already been acquired. The CLI reports scanned, imported, skipped and invalid entities separately.
- latest-all.json.bz2 is a snapshot. It is not an hourly or minute-by-minute update feed. Incremental updates need a separate, rate-limited change-feed sync with deletion/revision handling.
- Do not bypass Wikimedia's rate limits or download policy. Use the full dump for bulk acquisition rather than issuing millions of API/search requests.
- Wikidata covers a broad graph of entities and facts, but it is not an encyclopedia, a Q&A corpus, a complete science/medical corpus, or the whole internet. Additional licensed corpora must be acquired through their own dedicated adapters and license checks.

## Next ingestion layers

The source plan should add independent loaders rather than mixing incompatible formats:

1. Wikimedia encyclopedia text dumps, with page/revision attribution and CC BY-SA/GFDL compliance, kept separate from CC0 Wikidata.
2. OpenAlex CC0 research metadata, imported as bibliographic metadata rather than assumed full-text articles.
3. Public research and government datasets with per-record or per-file license metadata.
4. Specialist corpora for code, images, video, audio and speech, with rights and model-use restrictions checked for every dataset release.

A downloaded record is not automatically a trained model. This pipeline builds searchable local reference knowledge; model training, embeddings, evaluation, media handling and live web refresh are separate measured stages.
