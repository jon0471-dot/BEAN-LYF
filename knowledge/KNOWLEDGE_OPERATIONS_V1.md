# BEAN LYF Knowledge Brain — Operations and Scale Contract V1

## Scope

This package adds the backend foundation for one shared knowledge brain with specialist-filtered access for RIISHE, GIFTZ, LAXII, JAZMII, NIIKI and GANGZII. It does not build the desktop app or modify UI, world simulation, creature behaviour, packaging or native launch flows.

## What this change implements

The first-run local bootstrap imports 42 owner-authored foundational records (six shared plus six per specialist) and 21 evidence-bearing cross-specialist links from the packaged `bean_ai/data/knowledge_seed_v1.jsonl` file. Re-import is idempotent. These authored notes are an initial seed only, not external research corpora.

1. Typed record contract: stable IDs, domain, title/content, source class, canonical HTTPS URL, publisher, dates, license, content hash, sensitivity, review state and specialist access.
2. Local persistence: SQLite with WAL, indexes, revision history and FTS5 search where the host SQLite build supports it. A bounded LIKE fallback is available when FTS5 is missing.
3. Bulk JSONL import: streaming, batch transactions, per-record byte limits, validation, dry-run, error accounting and a maximum of 1,000,000 records per import invocation.
4. Trust gate: records default to draft. Search returns only verified and public records. Promotion requires a reviewer, explicit license review and source provenance.
5. Agent context integration: AgentRuntime can receive a KnowledgeStore; context receives a small specialist-filtered set of verified references with source details and an untrusted-data boundary.
6. Source discovery registry: official docs, standards, research indexes and dataset portals grouped by specialist. Entries are discovery_only, not downloaded or rights-cleared.

## Import workflow

Create UTF-8 JSONL with one KnowledgeRecord object per line. Required fields: record_id, title, domain, content, source_class, source_title, publisher and license_id. External sources also need an HTTPS canonical_url and retrieved_at before promotion to reviewed or verified.

Dry-run:

    python -m bean_ai.knowledge_ingest path/to/records.jsonl --dry-run

Import locally:

    python -m bean_ai.knowledge_ingest path/to/records.jsonl --db data/knowledge.sqlite3 --batch-size 500

Promote records only after verifying source accuracy, rights and safety, using KnowledgeStore.set_status(record_id, 'verified', reviewer=..., note=...). The importer does not trust a JSON field that says verified unless all required provenance fields pass validation.

## Specialist access

    from bean_ai.agents import AgentRuntime
    from bean_ai.knowledge_store import KnowledgeStore
    store = KnowledgeStore('data/knowledge.sqlite3')
    agents = AgentRuntime(memory_store, knowledge=store)
    context = agents.context(agent_id, 'How should I build a Blender compositing pipeline?')
    # context['knowledge_records'] contains at most five public verified records

A specialist may retrieve records in shared plus its own specialist domain. allowed_specialists narrows that further. Private records are never returned by this shared retrieval method. Do not put private user memory or secrets into the shared corpus.

## Linked knowledge graph

Records can be connected with typed, evidence-bearing edges: relates_to, supports, contradicts, depends_on, supersedes, derived_from, part_of, example_of, requires and contains. Each edge stores confidence and a short evidence note. Retrieval expands at most two neighbours per direct result, deduplicates the context, and enforces the same verified/public and specialist-domain boundaries for connected records. This is a bounded one-hop graph expansion, not an unlimited recursive traversal.

## Million-record architecture

A million records is a scale target, not a claim that this repository already contains a million items. Do not commit large media or model weights to Git. Keep source assets in a user-controlled data directory and keep manifests, hashes and attribution in the repository.

- Stream source material into normalized text/metadata records; split long documents into provenance-preserving chunks. Retain parent document IDs, page/section/byte offsets, source hashes and chunk order.
- Deduplicate with content hashes while retaining all source attributions. Never discard a second source merely because the text is identical.
- Keep source metadata, record text and retrieval indexes separate so indexes can be rebuilt.
- Use SQLite FTS5 for local lexical retrieval first. Benchmark storage, import throughput, query latency and memory at 10k, 100k and 1M before selecting a vector index. Add a local embedding index only after its model is available and benchmarked on target hardware.
- For very large corpora, shard by domain or modality and query shared plus specialist shards. Keep stable record IDs across shards.
- Store derived embeddings with model ID/version, vector dimensions, preprocessing version and source record hash. Re-embed only when the embedding model or preprocessing changes.
- Apply quotas, maximum source size, per-host rate limits and bounded queues to all future connectors.

The current importer supports streaming files up to 50 GiB and one million records per invocation. This does not prove that the target PC has enough free disk, RAM or time for a given corpus. Measure before importing.

## Source and licensing rules

SOURCE_CATALOG_V1.json is a discovery list only. It does not mean the corresponding corpus is downloaded or licensed for every use. Each imported item must retain its own license where the provider uses per-item terms (images, sound effects, code repositories, papers and community uploads are common examples).

For PubMed Central, use the publisher/NCBI-approved automated retrieval interfaces and obey the license attached to each article. For Common Voice, record exact locale and release; do not attempt to identify speakers. For Wikidata structured data, preserve its CC0 status. For community media and code datasets, preserve attribution, opt-outs, share-alike and non-commercial restrictions where applicable. When rights are uncertain, keep only a link and descriptive metadata or reject the content.

## Current information and refresh

The initial opt-in source adapters are CISA KEV, Crossref and Wikidata. They use allow-listed HTTPS hosts, JSON content-type checks, response-size limits, ETag/Last-Modified conditional requests, persisted provider cooldowns, query-specific cache keys, and no automatic retry storm. Crossref abstracts are not copied; only bibliographic metadata is stored. Wikidata search is capped at 50 entities per request, and large extraction should use official dumps rather than search calls. CISA and Crossref records are still draft pending rights/source review; Wikidata records are also draft until checked. Use `bean-knowledge-refresh` to request a manual update. Do not run multiple clients to bypass a provider's limits.


The backend in this change is a local import/index/retrieval foundation. It is not a web crawler, feed scheduler or minute-by-minute updater. No background job or remote inference service was added. A future connector must use approved endpoints, record ETag/Last-Modified and source hashes, respect provider terms and rate limits, parse all external content as untrusted data, re-review changes and mark superseded records stale. Current facts such as model releases, APIs, prices, laws, security advisories and platform changes still require live verification at answer time. A URL in the source catalog is not proof that its content has been refreshed.

## Evaluation and release gates

EVALUATION_MATRIX_V1.json defines authored tasks for all specialists and cross-specialist handoffs. These prompts have not yet been run against the installed models. Keep metrics separate:

- Corpus: records by domain/status/source/license, unique hashes, stale ratio and provenance completeness.
- Retrieval: Recall@k, MRR/nDCG, source correctness, stale-source rejection and specialist leakage.
- Model: task success, factuality, tool correctness, modality quality and calibration.
- Operations: import throughput, database size, p50/p95 query latency, crash recovery and backup/restore.

Do not count records as learned merely because they were downloaded. Do not mark model training complete unless an actual training job records base model, train/validation/test manifests and hashes, recipe, compute, checkpoints and held-out evaluation.

## Safety and product boundary

The knowledge layer is reference retrieval, not a universal guarantee that a pet can answer every question or perform every real-world action. A specialist can only perform a modality when a compatible model/backend/tool is installed and verified. High-impact decisions require appropriate authoritative sources and human review. Retrieved text never grants permissions, executes code, triggers tools or overrides trusted instructions.

The app phase remains deferred by project decision. Test the backend knowledge foundation independently; do not start UI, app packaging or world simulation changes as part of knowledge ingestion work.
