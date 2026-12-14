# BEAN LYF — Knowledge delivery ledger (20 build + 40 data PRs)

This delivery series contains **20 broad knowledge-build PRs** and **40 separate data-content PRs**.

## Broad build / connector PRs

PRs #332–#351 are the 20 broad source-area builds. They add importers, parser tests and source-specific acquisition instructions for Wikidata, OpenAlex, Crossref, Europe PMC, ClinicalTrials.gov, arXiv, Stack Exchange, NVD, GBIF, UniProt, PubChem, USGS, Library of Congress, Zenodo, Wikimedia Commons, Internet Archive, NOAA, PubMed, Wikipedia and Open Library. These 20 build PRs were merged.

## Data-content PRs

PRs #352–#391 add separate JSONL batches under `knowledge/data_batches/`. Each data PR contains five source-linked records except the first twenty, whose sizes are listed individually.

| PR | Batch | Source | Records |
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
| #372 | 21 | NIST AES | 5 |
| #373 | 22 | IETF HTTP Semantics RFC 9110 | 5 |
| #374 | 23 | IETF QUIC RFC 9000 | 5 |
| #375 | 24 | W3C WCAG 2.2 | 5 |
| #376 | 25 | Unicode UAX #29 | 5 |
| #377 | 26 | React state documentation | 5 |
| #383 | 27 | TypeScript Handbook | 5 |
| #378 | 28 | MDN Fetch API | 5 |
| #379 | 29 | Node.js event loop | 5 |
| #380 | 30 | Python data structures | 5 |
| #381 | 31 | NASA Earth facts | 5 |
| #382 | 32 | NASA Mars facts | 5 |
| #384 | 33 | NASA Apollo 11 | 5 |
| #385 | 34 | UNESCO Taj Mahal | 5 |
| #386 | 35 | UNESCO Great Barrier Reef | 5 |
| #387 | 36 | World Bank population indicator | 5 |
| #388 | 37 | WHO malaria guidelines | 5 |
| #389 | 38 | NOAA U.S. Climate Normals | 5 |
| #390 | 39 | U.S. Census 2020 | 5 |
| #391 | 40 | UN SDG 13 climate action | 5 |
| **Total** | | | **123** |

## Count honesty and trust state

The 123 entries above are the records committed to the curated JSONL data PRs. They are not 100,000 records. Source-catalog entries, crawler capacity, candidate URLs and PR counts are not imported knowledge records.

All new curated entries remain `draft`. They retain source URLs and explicit rights-review markers; none is promoted to verified status. The 100,000-record target remains open. Bulk source acquisition must be performed in the user's persistent local data environment and counted from a successful import report. No large source dumps or database files are stored in Git.

## Local import

After the data-content PRs have been merged, preview and import every JSONL batch:

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3 --dry-run

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3

The importer reads JSONL files in filename order, writes in bounded transactions and reports files, rows seen, accepted rows, invalid rows and final database statistics. Draft records remain draft and are not exposed by verified-only retrieval.
