# BEAN LYF Knowledge

This directory contains the shared specialist corpus, source discovery metadata and evaluation contracts.

- AI_SPECIALIST_CORPUS_V1.md: shared foundations and the six specialist knowledge packs.
- SOURCE_CATALOG_V1.json: candidate official docs, standards, datasets and portals. Entries are discovery leads, not downloaded content or blanket rights approval.
- EVALUATION_MATRIX_V1.json: authored prompts and acceptance criteria. No model scores are claimed.
- KNOWLEDGE_OPERATIONS_V1.md: ingestion, trust, scale, retrieval and privacy contract.

Runtime code lives in bean_ai/knowledge_store.py and bean_ai/knowledge_ingest.py. Bulk datasets stay in a user-controlled local data directory, not Git. Git stores schemas, manifests and authored references, not huge raw corpora or model weights.
