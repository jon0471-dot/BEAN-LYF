# internetarchive dataset source build

This PR adds an official API connector for real internetarchive catalog records. Maximum 5,000 records per explicit import. Records are source-attributed and remain draft until record-level reuse rights are reviewed. Media bytes/full text are not copied.

Run: `python -m bean_ai.knowledge_domain_archiveorg --query "topic" --limit 5000 --db data/knowledge/knowledge.sqlite3`.