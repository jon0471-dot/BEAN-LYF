# BEAN LYF — Knowledge delivery ledger (20 build + 40 data PRs)

This delivery series contains **20 broad knowledge-build PRs** and **40 separate data-content PRs**.

## Broad build / connector PRs

PRs #332–#351 are the 20 broad source-area builds. They add importers, parser tests and source-specific acquisition instructions for Wikidata, OpenAlex, Crossref, Europe PMC, ClinicalTrials.gov, arXiv, Stack Exchange, NVD, GBIF, UniProt, PubChem, USGS, Library of Congress, Zenodo, Wikimedia Commons, Internet Archive, NOAA, PubMed, Wikipedia and Open Library. These 20 build PRs were merged.

## Data-content PRs

PRs #352–#391 add separate JSONL batches under `knowledge/data_batches/`.

| PR | Batch | Source | Records | State at ledger update |
|---:|---:|---|---:|---|
| #352 | 01 | Wikidata | 1 | merged |
| #353 | 02 | OpenAlex | 1 | merged |
| #354 | 03 | Crossref | 1 | merged |
| #355 | 04 | Europe PMC | 1 | merged |
| #356 | 05 | ClinicalTrials.gov | 1 | merged |
| #357 | 06 | arXiv | 1 | merged |
| #358 | 07 | Stack Exchange | 1 | merged |
| #359 | 08 | NVD | 1 | merged |
| #360 | 09 | GBIF | 1 | merged |
| #361 | 10 | UniProt | 2 | merged |
| #362 | 11 | PubChem | 1 | merged |
| #363 | 12 | USGS | 1 | merged |
| #364 | 13 | Library of Congress | 1 | merged |
| #365 | 14 | Zenodo | 1 | merged |
| #366 | 15 | Wikimedia Commons | 1 | merged |
| #367 | 16 | Internet Archive | 1 | merged |
| #368 | 17 | NOAA | 1 | merged |
| #369 | 18 | PubMed | 3 | merged |
| #370 | 19 | Wikipedia | 1 | merged |
| #371 | 20 | Open Library | 1 | merged |
| #372 | 21 | NIST AES | 5 | open |
| #373 | 22 | IETF HTTP Semantics RFC 9110 | 5 | open |
| #374 | 23 | IETF QUIC RFC 9000 | 5 | open |
| #375 | 24 | W3C WCAG 2.2 | 5 | open |
| #376 | 25 | Unicode UAX #29 | 5 | open |
| #377 | 26 | React state documentation | 5 | open |
| #383 | 27 | TypeScript Handbook | 5 | open |
| #378 | 28 | MDN Fetch API | 5 | open |
| #379 | 29 | Node.js event loop | 5 | open |
| #380 | 30 | Python data structures | 5 | open |
| #381 | 31 | NASA Earth facts | 5 | open |
| #382 | 32 | NASA Mars facts | 5 | open |
| #384 | 33 | NASA Apollo 11 | 5 | open |
| #385 | 34 | UNESCO Taj Mahal | 5 | open |
| #386 | 35 | UNESCO Great Barrier Reef | 5 | open |
| #387 | 36 | World Bank population indicator | 5 | open |
| #388 | 37 | WHO malaria guidelines | 5 | open |
| #389 | 38 | NOAA U.S. Climate Normals | 5 | open |
| #390 | 39 | U.S. Census 2020 | 5 | open |
| #391 | 40 | UN SDG 13 climate action | 5 | open |
| **Total** | | | **123** | **23 merged / 100 open** |

## Count honesty and trust state

The repository's original 42 owner-authored starter records plus the 23 merged data-batch entries amount to **65 committed knowledge records** in the main branch at this ledger snapshot. The 100 records in PRs #372–#391 are still open and are not part of main until those PRs are merged.

The overall 100,000-record target remains open. Crawler capacity, source-catalog entries, candidate URLs, PR counts and generated summaries are not substitutes for successfully acquired and imported source records. All third-party source summaries remain `draft`; rights and quality review must happen before promotion to verified status. No large source dumps or database files are stored in Git.

## Local import

After PRs #372–#391 have been merged, preview and import all JSONL batches:

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3 --dry-run

    python -m bean_ai.knowledge_batch_import --directory knowledge/data_batches --db data/knowledge/knowledge.sqlite3

The importer reads JSONL files in filename order, writes in bounded transactions and reports files, rows seen, accepted rows, invalid rows and final database statistics. Draft records remain draft and are not exposed by verified-only retrieval.

## Parser regression follow-up

This ledger update is paired with fixes for five failures observed in the Windows Python regression run on the earlier importer PR: two missing `urllib.parse.quote` imports (Wikimedia Commons and Internet Archive), plus three parser calls using the wrong `published_at` keyword (Library of Congress, USGS and Zenodo). The matching helper expects `published`. The corrective PR must pass its new CI run before these fixes are considered verified.
