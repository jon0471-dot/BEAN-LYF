"""M5.1-C model-lock and installer workflow checks; no real weights are used."""
from __future__ import annotations

import hashlib
import importlib.util
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path
from unittest import mock

from bean_ai.gguf import read_gguf_identity
from bean_ai.model_lock import (
    MODEL_FILENAME,
    MODEL_REPOSITORY,
    MODEL_REVISION,
    MODEL_SHA256,
    MODEL_SIZE_DISPLAY_GB,
    UPSTREAM_REPOSITORY,
    UPSTREAM_REVISION,
    CONVERSION_REVISION,
    ModelLockError,
    validate_artifact,
    validate_gguf_identity,
    validate_repository_revision,
    verify_installed_model,
)
from tests.test_m51_local_ai import _synthetic_gguf

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / "tools" / "windows" / "riishe"


def _load_download_helper():
    spec = importlib.util.spec_from_file_location(
        "riishe_download_model", TOOLS / "download_model.py",
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ImmutableModelLockTests(unittest.TestCase):
    def test_locked_artifact_and_third_party_provenance_match_milestone_pin(self) -> None:
        self.assertEqual(MODEL_REPOSITORY, "SoAIHQ/Qwen3.5-9B-GGUF")
        self.assertEqual(MODEL_REVISION, "5032137e231885dbd88e43b118c87b804b461a61")
        self.assertEqual(MODEL_FILENAME, "Qwen3.5-9B-Q4_K_M.gguf")
        self.assertEqual(MODEL_SHA256, "ef6f244d63abcba4f8d30b7cbd9369e9e798fc33cf21109889373f59af329c93")
        self.assertEqual(str(MODEL_SIZE_DISPLAY_GB), "5.78")
        self.assertEqual(UPSTREAM_REPOSITORY, "Qwen/Qwen3.5-9B")
        self.assertEqual(UPSTREAM_REVISION, "c202236235762e1c871ad0ccb60c8ee5ba337b9a")
        self.assertEqual(CONVERSION_REVISION, "7fe450e19305b828c199d602c23a8337aaa1f03b")
        guide = (ROOT / "docs" / "M5_1_RIISHE_LLAMA_CPP.md").read_text(encoding="utf-8")
        self.assertIn("Qwen/Qwen3.5-9B", guide)
        self.assertIn("SoAIHQ/Qwen3.5-9B-GGUF", guide)
        self.assertIn("7fe450e19305b828c199d602c23a8337aaa1f03b", guide)

    def test_exact_repository_revision_is_required(self) -> None:
        validate_repository_revision(MODEL_REVISION)
        for value in ("main", MODEL_REVISION[:12], "0" * 40, ""):
            with self.subTest(value=value), self.assertRaises(ModelLockError):
                validate_repository_revision(value)

    def test_expected_filename_size_display_and_sha_are_enforced(self) -> None:
        expected_size = 5_780_000_000
        self.assertEqual(str(MODEL_SIZE_DISPLAY_GB), "5.78")
        validate_artifact(
            revision=MODEL_REVISION, filename=MODEL_FILENAME,
            expected_size=expected_size, actual_size=expected_size,
            expected_sha256=MODEL_SHA256, actual_sha256=MODEL_SHA256,
        )
        invalid = (
            {"revision": "main"},
            {"filename": "Qwen3.5-9B-Q4_K_S.gguf"},
            {"actual_size": expected_size - 1},
            {"expected_size": 5_774_999_999, "actual_size": 5_774_999_999},
            {"expected_sha256": "0" * 64},
            {"actual_sha256": "0" * 64},
        )
        for override in invalid:
            args = dict(
                revision=MODEL_REVISION, filename=MODEL_FILENAME,
                expected_size=expected_size, actual_size=expected_size,
                expected_sha256=MODEL_SHA256, actual_sha256=MODEL_SHA256,
            )
            args.update(override)
            with self.subTest(override=override), self.assertRaises(ModelLockError):
                validate_artifact(**args)

    def test_installed_file_hash_and_exact_size_are_read_from_disk(self) -> None:
        payload = b"synthetic-not-a-real-model"
        digest = hashlib.sha256(payload).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / MODEL_FILENAME
            path.write_bytes(payload)
            with mock.patch("bean_ai.model_lock.MODEL_SHA256", digest), mock.patch(
                "bean_ai.model_lock.MODEL_SIZE_DISPLAY_GB", Decimal("0.00"),
            ):
                self.assertEqual(
                    verify_installed_model(
                        path, revision=MODEL_REVISION, expected_size=len(payload),
                        expected_sha256=digest,
                    ),
                    digest,
                )
                with self.assertRaises(ModelLockError):
                    verify_installed_model(
                        path, revision=MODEL_REVISION, expected_size=len(payload) + 1,
                        expected_sha256=digest,
                    )

    def test_gguf_architecture_quantization_and_token_template_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / MODEL_FILENAME
            path.write_bytes(_synthetic_gguf(file_type=15))
            identity = read_gguf_identity(path)
        validate_gguf_identity(identity)
        self.assertEqual(identity.architecture, "qwen35")
        self.assertEqual(identity.quantization, "Q4_K_M")
        self.assertEqual(identity.tokenizer_model, "qwen")
        self.assertEqual(identity.token_count, 2)
        self.assertTrue(identity.chat_template_sha256)

    def test_gguf_changed_architecture_or_quantization_is_rejected(self) -> None:
        for arch, file_type in (("qwen2", 15), ("qwen35", 14)):
            with self.subTest(arch=arch, file_type=file_type), tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / MODEL_FILENAME
                path.write_bytes(_synthetic_gguf(architecture=arch, file_type=file_type))
                with self.assertRaises(ModelLockError):
                    validate_gguf_identity(read_gguf_identity(path))


class DownloadRecoveryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.helper = _load_download_helper()
        self.payload = b"locked-test-payload"
        self.digest = hashlib.sha256(self.payload).hexdigest()
        self.url = (
            f"https://huggingface.co/{self.helper.MODEL_REPOSITORY}/resolve/"
            f"{self.helper.MODEL_REVISION}/{self.helper.MODEL_FILENAME}?download=true"
        )
        self.validator = lambda **kw: None

    class Response:
        def __init__(
            self, url: str, chunks: list[bytes], *, status: int = 200,
            headers: dict[str, str] | None = None, fail_after: int | None = None,
        ):
            self.url = url
            self.chunks = iter(chunks)
            self.read_count = 0
            self.fail_after = fail_after
            self.status = status
            self.headers = headers or {}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def geturl(self):
            return self.url

        def getcode(self):
            return self.status

        def read(self, _size: int) -> bytes:
            self.read_count += 1
            if self.fail_after == self.read_count:
                raise OSError("simulated connection interruption")
            return next(self.chunks, b"")

    def test_interrupted_transfer_resumes_with_locked_range_and_validator(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / f".{self.helper.MODEL_FILENAME}.download-staging"
            transfer_url = self.url + "&token=never-persist-this"
            headers = {"Content-Length": str(len(self.payload)), "ETag": '"fixture-v1"'}
            def first_opener(request, timeout):
                self.assertEqual(timeout, 60)
                self.assertIsInstance(request, self.helper.Request)
                self.assertEqual(request.get_header("Range"), None)
                return self.Response(self.url, [self.payload[:5]], headers=headers, fail_after=2)

            with mock.patch.object(self.helper, "MODEL_SHA256", self.digest), \
                    mock.patch.object(self.helper, "validate_artifact", self.validator):
                with self.assertRaisesRegex(OSError, "interruption"):
                    self.helper.download_verified(
                        transfer_url, target, len(self.payload), self.digest,
                        model_filename=self.helper.MODEL_FILENAME, opener=first_opener,
                    )
                self.assertFalse(target.exists())
                partial = target.with_name(f".{target.name}.partial")
                state_path = target.with_name(f".{target.name}.partial.json")
                self.assertEqual(partial.read_bytes(), self.payload[:5])
                self.assertTrue(state_path.is_file())
                self.assertNotIn("never-persist-this", state_path.read_text(encoding="utf-8"))

                def resumed_opener(request, timeout):
                    self.assertEqual(timeout, 60)
                    self.assertEqual(request.get_header("Range"), "bytes=5-")
                    self.assertEqual(request.get_header("If-range"), '"fixture-v1"')
                    return self.Response(
                        self.url, [self.payload[5:]], status=206,
                        headers={
                            "Content-Length": str(len(self.payload) - 5),
                            "Content-Range": f"bytes 5-{len(self.payload) - 1}/{len(self.payload)}",
                            "ETag": '"fixture-v1"',
                        },
                    )
                recovered = self.helper.download_verified(
                    transfer_url, target, len(self.payload), self.digest,
                    model_filename=self.helper.MODEL_FILENAME, opener=resumed_opener,
                )
            self.assertEqual(recovered.read_bytes(), self.payload)
            self.assertFalse(partial.exists())
            self.assertFalse(state_path.exists())

    def test_range_ignored_restarts_instead_of_appending_full_response(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / f".{self.helper.MODEL_FILENAME}.download-staging"
            headers = {"Content-Length": str(len(self.payload)), "ETag": '"fixture-v1"'}
            with mock.patch.object(self.helper, "MODEL_SHA256", self.digest), \
                    mock.patch.object(self.helper, "validate_artifact", self.validator):
                def interrupted(request, **_kwargs):
                    return self.Response(self.url, [self.payload[:5]], headers=headers, fail_after=2)
                with self.assertRaisesRegex(OSError, "interruption"):
                    self.helper.download_verified(self.url, target, len(self.payload), self.digest, opener=interrupted)

                def ignores_range(request, **_kwargs):
                    self.assertEqual(request.get_header("Range"), "bytes=5-")
                    return self.Response(self.url, [self.payload], status=200, headers=headers)
                result = self.helper.download_verified(self.url, target, len(self.payload), self.digest, opener=ignores_range)
            self.assertEqual(result.read_bytes(), self.payload)

    def test_wrong_size_hash_redirect_and_changed_revision_fail_cleanly(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / self.helper.MODEL_FILENAME
            full_headers = {"Content-Length": str(len(self.payload))}
            with mock.patch.object(self.helper, "MODEL_SHA256", self.digest), \
                    mock.patch.object(self.helper, "validate_artifact", self.validator):
                with self.assertRaises(self.helper.DownloadVerificationError):
                    self.helper.download_verified(self.url, target, len(self.payload) + 1,
                                                  self.digest, opener=lambda *_a, **_k: self.Response(self.url, [self.payload], headers=full_headers))
                self.assertFalse(target.exists())
                with self.assertRaises(self.helper.DownloadVerificationError):
                    self.helper.download_verified(self.url, target, len(self.payload),
                                                  "0" * 64, opener=lambda *_a, **_k: self.Response(self.url, [self.payload], headers=full_headers))
                changed_url = self.url.replace(self.helper.MODEL_REVISION, "main")
                with self.assertRaises(self.helper.DownloadVerificationError):
                    self.helper.download_verified(changed_url, target, len(self.payload), self.digest)
                downgraded = self.Response("http://huggingface.co/file", [self.payload], headers=full_headers)
                with self.assertRaises(self.helper.DownloadVerificationError):
                    self.helper.download_verified(self.url, target, len(self.payload),
                                                  self.digest, opener=lambda *_a, **_k: downgraded)
                self.assertEqual(list(Path(directory).glob(".*.partial-*")), [])

    def test_existing_destination_is_never_replaced(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / self.helper.MODEL_FILENAME
            target.write_bytes(b"user data")
            with mock.patch.object(self.helper, "MODEL_SHA256", self.digest), \
                    mock.patch.object(self.helper, "validate_artifact", self.validator):
                with self.assertRaises(FileExistsError):
                    self.helper.download_verified(self.url, target, len(self.payload), self.digest)
            self.assertEqual(target.read_bytes(), b"user data")


class WindowsWorkflowLockTests(unittest.TestCase):
    def test_scripts_pin_revision_sha_size_and_provenance_without_mutable_model_ref(self) -> None:
        for name in ("Resolve-Model.ps1", "Install-Model.ps1", "Validate-Model.ps1"):
            text = (TOOLS / name).read_text(encoding="utf-8")
            with self.subTest(script=name):
                self.assertIn(MODEL_REVISION, text)
                self.assertIn(MODEL_SHA256, text)
                self.assertNotIn("/api/models/$repo`?blobs=true", text)
                self.assertNotIn("$repo/main", text)
        install = (TOOLS / "Install-Model.ps1").read_text(encoding="utf-8")
        self.assertIn("Refusing to overwrite existing model directory", install)
        self.assertIn("[long]$fileMetadata.lfs.size", install)
        self.assertIn("download_model.py", install)
        self.assertIn("--model-filename $filename", install)
        self.assertIn("CreateNew", install)

    def test_windows_script_parameters_and_failure_cleanup_are_explicit(self) -> None:
        install = (TOOLS / "Install-Model.ps1").read_text(encoding="utf-8")
        build = (TOOLS / "Build-Runtime.ps1").read_text(encoding="utf-8")
        runtime = (TOOLS / "Verify-Runtime.ps1").read_text(encoding="utf-8")
        preflight = (TOOLS / "Preflight.ps1").read_text(encoding="utf-8")
        self.assertIn("ValidatePattern('^[0-9a-f]{40}$')", install)
        self.assertIn("ValidateRange(512, 262144)", install)
        self.assertIn("ValidateSet('CPU', 'CUDA')", build)
        self.assertIn("ValidateSet('CPU', 'CUDA')", runtime)
        self.assertIn("Safe partial bytes from an interrupted transfer remain outside the Git checkout", install)
        self.assertIn("ValidateRange(0, 1099511627776)", install)
        self.assertIn(".riishe-qwen35-9b-q4km.download-staging", install)
        self.assertIn("$partialPath) { Remove-Item", install)
        self.assertIn("download_model.py", install)
        self.assertIn("nvcc", preflight)
        self.assertIn("cuda_driver_toolkit_compatible", preflight)
        self.assertIn("Remove-Item -LiteralPath $SourceRoot -Recurse -Force", build)
        self.assertIn("-DLLAMA_BUILD_SERVER=ON", build)

    def test_runtime_build_script_checks_pinned_qwen_recurrent_and_server_sources(self) -> None:
        build = (TOOLS / "Build-Runtime.ps1").read_text(encoding="utf-8")
        runtime = (TOOLS / "Verify-Runtime.ps1").read_text(encoding="utf-8")
        self.assertIn("9fcc40d3d4c42d8187e567243f840899985929e0", build)
        self.assertIn("src\\models\\qwen35.cpp", build)
        self.assertIn("llm_build_delta_net_base", build)
        self.assertIn("build_recurrent_attn", build)
        self.assertIn("LLAMA_BUILD_SERVER=ON", build)
        self.assertIn("--target llama-server", build)
        self.assertIn("executable_sha256 = $executableSha256", build)
        self.assertIn("executable_sha256 = $executableSha256", runtime)
        self.assertIn("differs from the successful pinned build record", runtime)


if __name__ == "__main__":
    unittest.main()
