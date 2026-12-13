# europepmc knowledge source

This build retrieves real records from the official europepmc source API and imports them into the local BEAN LYF SQLite store in batches. The default per-run ceiling is 5,000 records. External data is imported as **draft** and is excluded from normal retrieval until source terms and data quality are reviewed.

Run:

    python -m bean_ai.knowledge_domain_europepmc --query "your topic" --limit 5000 --db data/knowledge/knowledge.sqlite3

This adapter stores source metadata only and preserves stable source identifiers, publisher, canonical URL and retrieval time. It does not download full-text articles or restricted media. See the source API documentation in the module docstring for current limits and terms.