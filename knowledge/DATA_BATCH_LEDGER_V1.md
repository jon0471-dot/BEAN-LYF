# BEAN LYF — 40 PR data/build delivery ledger

This work is divided into **20 broad knowledge-build PRs** and **20 data-content PRs**.

## Build/connector PRs

PRs #332–#351 are the 20 broad source-area builds. They add importers, parser tests and source-specific acquisition instructions for Wikidata, OpenAlex, Crossref, Europe PMC, ClinicalTrials.gov, arXiv, Stack Exchange, NVD, GBIF, UniProt, PubChem, USGS, Library of Congress, Zenodo, Wikimedia Commons, Internet Archive, NOAA, PubMed, Wikipedia and Open Library.

## Data-content PRs

PRs #352–#371 are the separate data-content batch PRs. Each adds one source-linked JSONL file under `knowledge/data_batches/`.

| PR | Batch | Source | Records in the committed snapshot |
|---:|---:|---|---:|
| #352 | 01 | Wikidata | 1 |
| #353 | 02 | OpenAlex | 1 |
| #354 | 03 | Crossref | 1 |
| #355 | 04 | Europe PMC | 1 |
| #356 | 05 | ClinicalTrials.gov | 1 |
| #357 | 06 | arXiv | 1 |
| #358 | 07 | Stack Exchange | 1 |
| #359 | 08 | NVD | 1 |
| #360 | 09 | GBIF | 1 |
| #361 | 10 | UniProt | 2 |
| #362 | 11 | PubChem | 1 |
| #363 | 12 | USGS | 1 |
| #364 | 13 | Library of Congress | 1 |
| #365 | 14 | Zenodo | 1 |
| #366 | 15 | Wikimedia Commons | 1 |
| #367 | 16 | Internet Archive | 1 |
| #368 | 17 | NOAA | 1 |
| #369 | 18 | PubMed | 3 |
| #370 | 19 | Wikipedia | 1 |
| #371 | 20 | Open Library | 1 |
| **Total** | | | **23** |

## Count honesty

The 23 records above are the contents of these curated data packs. They are not 100,000 records. PR counts, source-catalog entries, crawler capacity and candidate URLs are not data-record counts.

The 100,000 target remains open. The 20 build PRs provide source-specific acquisition paths, but real bulk downloads must be run in the user's persistent local data environment and counted from successful import reports. External records remain draft until source terms and record quality are reviewed. No large dump/database files are stored in Git.

## One-command local import

After the data-content PRs have been merged, preview and import every JSONL batch:

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3 --dry-run

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3

The command imports all JSONL files in filename order, in bounded transactions, and reports files, rows seen, accepted rows, invalid rows and final database statistics. Draft records remain draft and are not exposed by verified-only retrieval.
