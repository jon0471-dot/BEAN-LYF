# BEAN LYF Knowledge

This directory holds the authored shared/specialist corpus, source discovery metadata and evaluation contracts.

- \`AI_SPECIALIST_CORPUS_V1.md\`: the original shared foundations and six specialist knowledge packs.
- \`SOURCE_CATALOG_V1.json\`: 51 candidate official docs, standards, datasets and portals. Entries are discovery leads, not downloaded content or blanket rights approval.
- \`EVALUATION_MATRIX_V1.json\`: 28 authored prompts and acceptance criteria. No model scores are claimed.
- \`KNOWLEDGE_OPERATIONS_V1.md\`: ingestion, trust, linked retrieval, scale and privacy contract.

The packaged runtime seed is \`bean_ai/data/knowledge_seed_v1.jsonl\`: 42 owner-authored foundational records (six shared and six for each specialist), linked by 21 typed edges. \`bean_ai/knowledge_seed.py\` imports that seed idempotently on local platform startup. The seed is an initial foundation, not a comprehensive knowledge base.

Runtime code lives in \`bean_ai/knowledge_store.py\`, \`bean_ai/knowledge_ingest.py\` and \`bean_ai/agents.py\`. Bulk datasets stay in a user-controlled local data directory, not Git. Git stores schemas, manifests, source attribution and a small authored seed, not huge raw corpora, licensed media collections or model weights.
