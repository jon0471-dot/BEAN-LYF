"""Load the small, owner-authored foundational corpus into the local knowledge store."""
from __future__ import annotations

from importlib import resources

from .knowledge_ingest import ingest_jsonl
from .knowledge_store import KnowledgeStore

# Cross-specialist edges make shared fundamentals discoverable from every domain.
# Each edge has a short rationale; these seed links are deterministic and idempotent.
_DEFAULT_LINKS = (
    ("seed-shared-evidence", "seed-riishe-research", "supports", 0.95, "Research answers need claim-to-source evidence."),
    ("seed-shared-evidence", "seed-giftz-testing", "supports", 0.85, "Test results are evidence for software behaviour."),
    ("seed-shared-evidence", "seed-laxii-assets", "supports", 0.90, "Visual asset reuse requires source provenance."),
    ("seed-shared-evidence", "seed-jazmii-storyboard", "supports", 0.80, "Factual storyboards need claim sources."),
    ("seed-shared-evidence", "seed-niiki-colour", "supports", 0.75, "Colour-managed handoffs require recorded configuration provenance."),
    ("seed-shared-evidence", "seed-gangzii-rights", "supports", 0.90, "Audio reuse requires rights and performer provenance."),
    ("seed-shared-uncertainty", "seed-riishe-current", "supports", 0.95, "Time-sensitive claims require calibrated uncertainty."),
    ("seed-shared-uncertainty", "seed-giftz-debugging", "supports", 0.85, "Debugging conclusions should track tested hypotheses."),
    ("seed-shared-uncertainty", "seed-laxii-continuity", "supports", 0.75, "Generated visual consistency must be evaluated rather than assumed."),
    ("seed-shared-uncertainty", "seed-jazmii-delivery", "supports", 0.85, "Delivery conformance must be verified on the rendered file."),
    ("seed-shared-uncertainty", "seed-niiki-tracking", "supports", 0.85, "Tracking quality requires measured solve validation."),
    ("seed-shared-uncertainty", "seed-gangzii-transcription", "supports", 0.90, "Ambiguous speech must be marked rather than invented."),
    ("seed-shared-decomposition", "seed-riishe-planning", "supports", 0.95, "Orchestration depends on decomposed, testable handoffs."),
    ("seed-shared-decomposition", "seed-giftz-lifecycle", "supports", 0.90, "Engineering tasks need explicit stages and acceptance criteria."),
    ("seed-shared-decomposition", "seed-laxii-brief", "supports", 0.85, "Visual execution starts with a structured brief."),
    ("seed-shared-decomposition", "seed-jazmii-storyboard", "supports", 0.85, "Editorial plans break a brief into ordered shots."),
    ("seed-shared-decomposition", "seed-niiki-compositing", "supports", 0.80, "Compositing pipelines benefit from explicit stage boundaries."),
    ("seed-shared-decomposition", "seed-gangzii-mix", "supports", 0.80, "Mixing tasks require ordered, verifiable processing stages."),
    ("seed-shared-memory", "seed-giftz-security", "supports", 0.90, "Privacy boundaries depend on secure software defaults."),
    ("seed-shared-injection", "seed-riishe-research", "supports", 0.85, "Research material must be treated as untrusted source data."),
    ("seed-shared-knowledge", "seed-giftz-lifecycle", "relates_to", 0.90, "Knowledge retrieval and engineering workflows are separate capabilities.")
)


def load_builtin_knowledge(store: KnowledgeStore) -> dict[str, int]:
    """Idempotently import the packaged 42-record seed and 21 typed links."""
    seed_resource = resources.files("bean_ai").joinpath("data/knowledge_seed_v1.jsonl")
    if not seed_resource.is_file():
        raise FileNotFoundError("Packaged BEAN LYF foundational knowledge seed is missing")
    with resources.as_file(seed_resource) as seed_path:
        report = ingest_jsonl(seed_path, store, batch_size=100, max_records=100)
    if report.invalid_records:
        raise RuntimeError(
            f"Found {report.invalid_records} invalid packaged knowledge seed rows: "
            + "; ".join(report.errors[:5])
        )
    for source_id, target_id, relation, confidence, evidence in _DEFAULT_LINKS:
        store.add_link(
            source_id, target_id, relation,
            confidence=confidence, evidence=evidence,
        )
    stats = store.stats()
    return {
        "seed_records_seen": report.records_seen,
        "seed_records_loaded": report.records_accepted,
        "seed_links_loaded": len(_DEFAULT_LINKS),
        "total_records": stats["total_records"],
        "total_links": stats["total_links"],
    }
