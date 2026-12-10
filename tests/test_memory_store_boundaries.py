"""Regression tests for bounded, consent-gated SQLite memory persistence."""
import tempfile
import unittest
from pathlib import Path

from bean_ai.memory import MemoryError, MemoryStore


class MemoryStoreBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = MemoryStore(Path(self.temp.name) / "memory.sqlite3")

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def test_01_explicit_consent_is_required_for_memory(self):
        with self.assertRaises(MemoryError):
            self.store.save_memory("owner", "remember", approved=False)

    def test_02_explicit_consent_is_required_for_conversation_history(self):
        with self.assertRaises(MemoryError):
            self.store.save_conversation_message("conversation", "user", "hello", approved=False)

    def test_03_owner_id_must_be_text(self):
        for value in (None, 7, [], {}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                self.store.save_memory(value, "valid", approved=True)

    def test_04_owner_id_must_be_nonblank_and_bounded(self):
        for value in (" ", "x" * 129):
            with self.subTest(length=len(value)), self.assertRaises(ValueError):
                self.store.save_memory(value, "valid", approved=True)

    def test_05_memory_payload_limit_counts_utf8_bytes(self):
        with self.assertRaises(ValueError):
            self.store.save_memory("owner", "é" * 8193, approved=True)

    def test_06_tags_must_be_a_tuple(self):
        with self.assertRaises(ValueError):
            self.store.save_memory("owner", "valid", approved=True, tags=["pet"])

    def test_07_tags_reject_blank_nontext_and_oversized_entries(self):
        for tags in (("",), ("x" * 65,), (None,)):
            with self.subTest(tags=tags), self.assertRaises(ValueError):
                self.store.save_memory("owner", "valid", approved=True, tags=tags)

    def test_08_tags_reject_duplicates(self):
        with self.assertRaises(ValueError):
            self.store.save_memory("owner", "valid", approved=True, tags=("pet", "pet"))

    def test_09_memory_kind_must_be_an_allowed_string(self):
        for kind in ("unknown", None, []):
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                self.store.save_memory("owner", "valid", approved=True, kind=kind)

    def test_10_conversation_identity_and_role_are_validated(self):
        for conversation_id, role in ((None, "user"), (" ", "user"), ("c", []), ("c", "admin")):
            with self.subTest(conversation_id=conversation_id, role=role), self.assertRaises(ValueError):
                self.store.save_conversation_message(conversation_id, role, "hello", approved=True)

    def test_11_conversation_content_limit_counts_utf8_bytes(self):
        with self.assertRaises(ValueError):
            self.store.save_conversation_message("c", "user", "é" * 32769, approved=True)

    def test_12_conversation_rejects_boolean_limit(self):
        with self.assertRaises(ValueError):
            self.store.conversation("c", limit=True)

    def test_13_conversation_rejects_nontext_identity(self):
        with self.assertRaises(ValueError):
            self.store.conversation([], limit=10)

    def test_14_memory_search_rejects_nontext_query(self):
        with self.assertRaises(ValueError):
            self.store.search("owner", None)

    def test_15_memory_search_rejects_boolean_limit(self):
        with self.assertRaises(ValueError):
            self.store.search("owner", "pet", limit=True)

    def test_16_memory_search_rejects_oversized_query(self):
        with self.assertRaises(ValueError):
            self.store.search("owner", "q" * 4097)

    def test_17_delete_operations_validate_identity_before_sql(self):
        with self.assertRaises(ValueError):
            self.store.delete_conversation(" ")
        with self.assertRaises(ValueError):
            self.store.delete_owner(None)

    def test_18_agent_documents_must_be_json_objects_with_finite_values(self):
        for document in ([], {"score": float("nan")}, {"score": float("inf")}):
            with self.subTest(document=document), self.assertRaises(ValueError):
                self.store.save_agent("agent", document)

    def test_19_agent_identity_and_document_size_are_bounded(self):
        with self.assertRaises(ValueError):
            self.store.save_agent(" ", {"name": "Miso"})
        with self.assertRaises(ValueError):
            self.store.save_agent("agent", {"payload": "x" * (256 * 1024)})

    def test_20_audit_proof_and_training_records_validate_inputs(self):
        with self.assertRaises(ValueError):
            self.store.audit_tool("", "agent", "tool", "ok", "in", "out")
        with self.assertRaises(ValueError):
            self.store.save_inference_proof("RIISHE", "model", "v1", [])
        with self.assertRaises(ValueError):
            self.store.save_training_run("", {"epoch": 1})
        with self.assertRaises(ValueError):
            self.store.save_training_run("run", {"metric": float("nan")})

    def test_valid_memory_and_agent_round_trip_remains_supported(self):
        saved = self.store.save_memory("owner", "Miso likes quiet gardens", approved=True, tags=("pet",))
        self.assertEqual(self.store.search("owner", "gardens")[0].record_id, saved.record_id)
        self.store.save_agent("agent", {"name": "Miso", "traits": ["gentle"]})
        self.assertEqual(self.store.load_agent("agent"), {"name": "Miso", "traits": ["gentle"]})


if __name__ == "__main__":
    unittest.main()
