# clinicaltrials broad knowledge build

Official source-specific connector; per-run cap: 5,000 records. Records are imported as draft by default, with publisher, record identifier, canonical source link and retrieval time retained. Source metadata only; no bulk HTML scraping. Review the data source and reuse terms before promoting records.

Run: `python -m bean_ai.knowledge_domain_clinicaltrials --query "topic" --limit 5000 --db data/knowledge/knowledge.sqlite3`.