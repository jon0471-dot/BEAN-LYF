# zenodo dataset source build

This PR adds an official API connector for real zenodo catalog records. Maximum 5,000 records per explicit import. Records are source-attributed and remain draft until record-level reuse rights are reviewed. Media bytes/full text are not copied.

Run: `python -m bean_ai.knowledge_domain_zenodo --query "topic" --limit 5000 --db data/knowledge/knowledge.sqlite3`.