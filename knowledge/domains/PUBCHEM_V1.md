# pubchem knowledge build

This connector imports real source records, up to 5,000 per run, through the official pubchem API. It stores source identifiers, canonical URLs, attribution, retrieval timestamps and source-specific license labels. Imports are draft by default. It does not download or redistribute large dump files.

Run: `python -m bean_ai.knowledge_domain_pubchem --query "topic" --limit 5000 --db data/knowledge/knowledge.sqlite3`.
