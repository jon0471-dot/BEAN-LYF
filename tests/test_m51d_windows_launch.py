"""Static regression checks for the Windows RIISHE launch path.

PowerShell is unavailable on the Linux test runner, so these checks verify the
committed argument vector and native-exit handling without claiming execution.
The paired Pester suite exercises native argv forwarding on Windows.
"""
from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WINDOWS = ROOT / "tools" / "windows" / "riishe"


class RiisheLaunchStaticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.launch = (WINDOWS / "Run-Riishe.ps1").read_text(encoding="utf-8")
        cls.e2e = (WINDOWS / "Test-Riishe-E2E.ps1").read_text(encoding="utf-8")
        cls.cancel_ps = (WINDOWS / "Cancel-Riishe.ps1").read_text(encoding="utf-8")
        cls.cancel_py = (WINDOWS / "cancel_chat.py").read_text(encoding="utf-8")
        cls.stop = (WINDOWS / "Stop-Riishe.ps1").read_text(encoding="utf-8")
        cls.cli = (ROOT / "bean_ai" / "__main__.py").read_text(encoding="utf-8")

    def test_launch_splats_the_constructed_chat_argument_vector_in_order(self) -> None:
        match = re.search(r"\$chatArgs\s*=\s*@\((.*?)\n\)", self.launch, re.DOTALL)
        self.assertIsNotNone(match, "Run-Riishe must build a PowerShell string[] argument list")
        block = match.group(1)
        ordered_fragments = (
            "'chat'", "'--data-dir', $dataRoot", "'--model-dir', $modelPath",
            "'--llama-server', $runtimePath", "'--device-mode', $DeviceMode.ToLowerInvariant()",
            "'--runtime-log-dir', $verificationRoot", "'--context-size', \"$ContextSize\"",
            "'--gpu-layers', \"$GpuLayers\"", "'--device-index', \"$DeviceIndex\"",
            "'--conversation-id', $ConversationId", "'--model-id', 'riishe-qwen35-9b-q4km'",
            "'--prompt', $Prompt", "'--max-tokens', \"$MaxTokens\"",
            "'--timeout', \"$TimeoutSeconds\"",
        )
        positions = [block.find(fragment) for fragment in ordered_fragments]
        self.assertTrue(all(position >= 0 for position in positions), ordered_fragments)
        self.assertEqual(positions, sorted(positions), "CLI options must retain the documented order")
        self.assertIn("& $beanAi.Source @chatArgs", self.launch)
        self.assertNotRegex(self.launch, r"(?m)\$beanAi\.Source\s+@args\b")
        self.assertNotRegex(self.launch, r"(?m)\$beanAi\.Source\s+\$args\b")

    def test_paths_prompts_optional_context_model_and_consent_remain_separate_values(self) -> None:
        for fragment in (
            "'--model-dir', $modelPath", "'--llama-server', $runtimePath",
            "'--prompt', $Prompt", "'--context-size', \"$ContextSize\"",
            "'--model-id', 'riishe-qwen35-9b-q4km'",
            "if ($PersistHistory) { $chatArgs += '--persist-history' }",
        ):
            with self.subTest(fragment=fragment):
                self.assertIn(fragment, self.launch)
        self.assertIn("ConvertTo-Json -InputObject ([string[]]$chatArgs) -Compress", self.launch)
        self.assertNotIn("Invoke-Expression", self.launch)
        self.assertNotIn("Start-Process", self.launch)

    def test_absent_or_invalid_input_has_mandatory_validation_or_path_diagnostic(self) -> None:
        for fragment in (
            "[Parameter(Mandatory = $true)][string]$Executable",
            "[Parameter(Mandatory = $true)][string]$ModelDirectory",
            "[Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Prompt",
            "[Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9._-]{1,96}$')][string]$ConversationId",
            "[ValidateSet('CPU', 'CUDA')][string]$DeviceMode = 'CUDA'",
            "[ValidateRange(0, 10000)][int]$GpuLayers = 0",
            "CUDA mode requires an explicit positive GpuLayers value",
            "CPU mode requires GpuLayers=0",
            "llama-server executable was not found:",
            "Model directory was not found:",
            "bean-ai must resolve to an installed native executable",
        ):
            with self.subTest(fragment=fragment):
                self.assertIn(fragment, self.launch)

    def test_native_exit_code_is_logged_preserved_and_reported_on_failure(self) -> None:
        invocation = self.launch.index("& $beanAi.Source @chatArgs")
        capture = self.launch.index("$nativeExitCode = [int]$LASTEXITCODE")
        preserve = self.launch.index("$global:LASTEXITCODE = $nativeExitCode")
        failure = self.launch.index('bean-ai chat failed with native exit code')
        self.assertLess(invocation, capture)
        self.assertLess(capture, preserve)
        self.assertLess(preserve, failure)
        self.assertIn('Write-Host "BEAN_AI_NATIVE_EXIT_CODE=$nativeExitCode"', self.launch)
        self.assertIn("$ErrorActionPreference = 'Continue'", self.launch)
        self.assertIn("$PSNativeCommandUseErrorActionPreference = $false", self.launch)
        self.assertIn('Start-Transcript -LiteralPath $transcriptPath -NoClobber', self.launch)
        self.assertNotIn("2>$null", self.launch)

    def test_cli_contract_and_other_workflows_use_explicit_argument_arrays(self) -> None:
        for flag in (
            "chat.add_argument(\"--data-dir\", type=Path, required=True)",
            "chat.add_argument(\"--model-dir\", type=Path, action=\"append\", required=True)",
            "chat.add_argument(\"--llama-server\", type=Path, required=True)",
            "chat.add_argument(\"--context-size\"", "chat.add_argument(\"--model-id\")",
            "chat.add_argument(\"--prompt\", required=True)", "chat.add_argument(\"--timeout\"",
        ):
            with self.subTest(flag=flag):
                self.assertIn(flag, self.cli)
        self.assertIn("& $beanAi.Source @chatArgs", self.e2e)
        self.assertIn("& $beanAi.Source @timeoutArgs", self.e2e)
        for script_name, text in (("Run-Riishe", self.launch), ("E2E", self.e2e)):
            with self.subTest(script=script_name):
                self.assertNotRegex(text, r"(?m)\s@args\b|\$beanAi\.Source\s+\$args\b")

    def test_reproducible_runtime_package_records_each_dependency_and_excludes_unverified_claims(self) -> None:
        build = (WINDOWS / "Build-Runtime.ps1").read_text(encoding="utf-8")
        package = (WINDOWS / "Package-Runtime.ps1").read_text(encoding="utf-8")
        verify = (WINDOWS / "Test-RuntimePackage.ps1").read_text(encoding="utf-8")
        self.assertIn("GGML_NATIVE=OFF", build)
        self.assertIn("source_tree = $sourceTree", build)
        self.assertIn("build_jobs = $BuildJobs", build)
        for field in ("dependency_files", "source_commit", "source_tree", "executable_sha256", "inference_verified = $false"):
            self.assertIn(field, package)
        self.assertIn("-Filter '*.dll'", package)
        self.assertIn("Compare-Object", verify)
        self.assertIn("model_load_verified = $false", verify)
        self.assertIn("inference_verified = $false", verify)

    def test_one_command_acceptance_checks_exact_model_resources_and_real_riishe_path(self) -> None:
        acceptance = (WINDOWS / "Accept-Riishe.ps1").read_text(encoding="utf-8")
        resources = (WINDOWS / "Test-Riishe-Resources.ps1").read_text(encoding="utf-8")
        self.assertIn("exact-locked-model-sha-and-gguf-identity", acceptance)
        self.assertIn("runtime-package-dependencies-and-pinned-identity", acceptance)
        self.assertIn("conservative-measured-resource-preflight", acceptance)
        self.assertIn("real-riishe-token-stream-contextual-followup-and-lifecycle", acceptance)
        self.assertIn("ConfirmNetworkDisconnected", acceptance)
        self.assertNotIn("Install-Model.ps1", acceptance)
        self.assertIn("DeviceMode -eq 'CPU'", self.e2e)
        self.assertIn("$deviceModeLower", self.e2e)
        self.assertIn("$modelBytes * 1.5", resources)
        self.assertIn("not a fit guarantee", resources)

    def test_cancellation_targets_its_child_and_shutdown_filters_by_model(self) -> None:
        self.assertIn("subprocess.Popen(", self.cancel_py)
        self.assertIn("creationflags=subprocess.CREATE_NEW_PROCESS_GROUP", self.cancel_py)
        self.assertIn("process.send_signal(signal.CTRL_BREAK_EVENT)", self.cancel_py)
        self.assertIn("exit_code = process.wait(", self.cancel_py)
        self.assertIn("chat_pid={process.pid}", self.cancel_py)
        self.assertNotIn("taskkill", self.cancel_py.lower())
        self.assertIn("--model-dir $modelPath", self.cancel_ps)
        self.assertIn("--conversation-id $ConversationId", self.cancel_ps)
        self.assertIn("CommandLine.IndexOf($resolvedModel", self.stop)
        self.assertIn("Do not kill by name", self.stop)


if __name__ == "__main__":
    unittest.main()
