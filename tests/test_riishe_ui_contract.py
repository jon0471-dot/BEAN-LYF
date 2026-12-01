"""Static integration checks for the Godot RIISHE page (Godot is optional here)."""
from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class RiisheUIContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.main = (ROOT / "app/scripts/main.gd").read_text(encoding="utf-8")
        cls.client = (ROOT / "app/scripts/ai/riishe_chat_client.gd").read_text(encoding="utf-8")
        cls.page = (ROOT / "app/scripts/ai/riishe_chat.gd").read_text(encoding="utf-8")
        cls.check_runner = (ROOT / "app/run_checks.py").read_text(encoding="utf-8")

    def test_existing_navigation_registers_dedicated_riishe_page(self) -> None:
        self.assertIn('const RiisheChat = preload("res://scripts/ai/riishe_chat.gd")', self.main)
        self.assertIn('["riishe", "11   RIISHE Chat"]', self.main)
        self.assertIn('pages["riishe"] = RiisheChat.new()', self.main)
        self.assertIn('"riishe": ["LOCAL INTELLIGENCE  /  11", "RIISHE Chat"]', self.main)

    def test_client_uses_authenticated_loopback_rpc_and_bounded_inputs(self) -> None:
        self.assertIn('const CONNECTION_FILE := "user://ai/connection.json"', self.client)
        self.assertIn('^http://127\\\\.0\\\\.0\\\\.1:', self.client)
        for method in (
            '"riishe.status"', '"riishe.conversations.list"', '"riishe.conversations.get"',
            '"riishe.conversations.delete"', '"riishe.chat.start"', '"riishe.chat.poll"',
            '"riishe.chat.cancel"', '"riishe.chat.close"',
        ):
            with self.subTest(method=method):
                self.assertIn(method, self.client)
        self.assertIn("MAX_PROMPT_BYTES := 1048576", self.client)
        self.assertIn("MAX_RPC_RESPONSE_BYTES := 16777216", self.client)

    def test_ui_has_stream_stop_consent_and_confirmed_deletion_controls(self) -> None:
        for fragment in (
            '"Allow saved history"', 'confirm_consent.confirmed.connect(_confirm_enable_consent)',
            'Turning it off stops future reads and saves; it does not delete existing history.',
            '"Stop generation"', 'client.cancel_chat(active_request_id)',
            'confirm_delete.confirmed.connect(_delete_selected)',
            'client.delete_conversation(deleted_id, consent, true)',
            'client.poll_chat(request_id, active_cursor)',
        ):
            with self.subTest(fragment=fragment):
                self.assertIn(fragment, self.page)

    def test_unavailable_or_failed_generation_does_not_create_fallback_text(self) -> None:
        self.assertIn("no fallback response is available", self.page)
        self.assertIn("No response was generated.", self.page)
        self.assertIn('client.start_chat(', self.page)
        self.assertIn('selected_provider_id == "ovhcloud" and remote_session_active', self.page)
        self.assertIn('"Send this active conversation to OVHcloud?"', self.page)
        self.assertIn('provider_indicator', self.page)
        self.assertNotIn("return \"Hello", self.page)
        self.assertNotIn("predefined_response", self.page)

    def test_application_check_runner_includes_both_new_gdscript_modules(self) -> None:
        self.assertIn("res://scripts/ai/riishe_chat_client.gd", self.check_runner)
        self.assertIn("res://scripts/ai/riishe_chat.gd", self.check_runner)


if __name__ == "__main__":
    unittest.main()
