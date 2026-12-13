# BEAN LYF — 100,000-record acquisition ledger

## Target and counting rule

Target: **100,000 real source records**, distributed across 20 broad source builds at a planning target of 5,000 accepted records each.

This ledger is a target, not a statement that the records are already present. At the time this plan was added, the committed built-in seed remained 42 owner-authored records. PR #332 adds a Wikidata dump importer, and PRs #333–#351 add 19 further source importers. **The 100,000 records become present only after those importers have been run against the local database and their reports total at least 100,000 unique, accepted records.**

Count only:
- A unique stable source record successfully inserted into the local KnowledgeStore.
- Records with an actual upstream source ID and canonical URL.
- Records whose content/metadata and license/provenance fields passed schema validation.

Do not count:
- Source catalogue entries or candidate URLs.
- Connector code, tests, prompts, generated summaries or model weights.
- Duplicate records, skipped pages, failed rows or merely downloaded files.
- Records that are not yet imported into the database.

## The 20 broad source builds

Each build has a per-run ceiling of 5,000 records. For Wikidata, pass --max-records 5000 even though its importer supports a larger per-run ceiling. The API connectors expose --limit 5000. Dump connectors use --limit 5000 after the dump has been downloaded locally.

| # | PR | Broad knowledge area | Source | Importer |
|---:|---:|---|---|---|
| 1 | #332 | General entities and structured facts | Wikidata | bean_ai.knowledge_bulk |
| 2 | #333 | Scholarly works and research graph | OpenAlex | bean_ai.knowledge_domain_openalex |
| 3 | #334 | DOI, journals and publication metadata | Crossref | bean_ai.knowledge_domain_crossref |
| 4 | #335 | Biomedical research literature metadata | Europe PMC | bean_ai.knowledge_domain_europepmc |
| 5 | #336 | Clinical study registry metadata | ClinicalTrials.gov | bean_ai.knowledge_domain_clinicaltrials |
| 6 | #337 | Mathematics, physics and computing research | arXiv | bean_ai.knowledge_domain_arxiv |
| 7 | #338 | Programming and software engineering Q&A metadata | Stack Exchange | bean_ai.knowledge_domain_stackexchange |
| 8 | #339 | Vulnerabilities and software security | NVD | bean_ai.knowledge_domain_nvd |
| 9 | #340 | Biodiversity and taxonomy observations | GBIF | bean_ai.knowledge_domain_gbif |
| 10 | #341 | Protein and molecular biology records | UniProt | bean_ai.knowledge_domain_uniprot |
| 11 | #342 | Chemical compound properties | PubChem | bean_ai.knowledge_domain_pubchem |
| 12 | #343 | Earthquakes and geoscience observations | USGS | bean_ai.knowledge_domain_usgs |
| 13 | #344 | Historical and cultural collection metadata | Library of Congress | bean_ai.knowledge_domain_loc |
| 14 | #345 | Open research outputs and dataset metadata | Zenodo | bean_ai.knowledge_domain_zenodo |
| 15 | #346 | Image/media attribution and license metadata | Wikimedia Commons | bean_ai.knowledge_domain_commons |
| 16 | #347 | Digital archive catalog metadata | Internet Archive | bean_ai.knowledge_domain_archiveorg |
| 17 | #348 | Weather and climate observations | NOAA NCEI | bean_ai.knowledge_domain_noaa |
| 18 | #349 | PubMed biomedical bibliography | PubMed / NCBI | bean_ai.knowledge_domain_pubmed |
| 19 | #350 | Encyclopedia article knowledge | English Wikipedia dump | bean_ai.knowledge_domain_wikipedia |
| 20 | #351 | Books, authors and bibliographic knowledge | Open Library dump | bean_ai.knowledge_domain_openlibrary |

## Expected ceiling

20 × 5,000 = 100,000 planned records. This is not a promise that every query/source will return 5,000 eligible rows; the source may return fewer, and duplicate IDs are upserted rather than counted as new records. Run broader approved queries or alternate date ranges only within the source's own API/dump terms.

## Storage and run order

All imports write into the same local database path:

    data/knowledge/knowledge.sqlite3

Do not place large dumps or the SQLite database in GitHub. Download the source dump into a persistent local data directory first. The Wikipedia and Open Library modules read existing local dump files and do not download multi-gigabyte source files themselves.

Example first run:

    python -m bean_ai.knowledge_bulk --dump path/to/latest-all.json.bz2 --max-records 5000 --db data/knowledge/knowledge.sqlite3

Example API connector:

    python -m bean_ai.knowledge_domain_openalex --query "machine learning" --limit 5000 --db data/knowledge/knowledge.sqlite3

Each importer prints its accepted record count and resulting database statistics. Save each run report as part of the local acquisition log. Add source IDs/records imported across all 20 reports; stop at the target only when the unique count is at least 100,000.

## Rights, trust and retrieval

External imports default to **draft**. Drafts are intentionally unavailable in normal verified/public retrieval. Review the source license at the record/dataset level before promotion. GBIF, Wikimedia Commons, Internet Archive, Zenodo and similar user-contributed sources require individual license/attribution checks. Do not infer that a whole platform has one license. Abstracts, full text, audio, images, videos and code are not indiscriminately copied by these metadata connectors.

This acquisition produces a searchable local reference corpus. It does not train model weights, guarantee truth, or enable every physical/digital action. Current facts still require live checking. Evaluation of retrieval and model behaviour is a separate gate after the records have been acquired and rights-reviewed.
