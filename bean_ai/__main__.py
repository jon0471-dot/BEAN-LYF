"""Command-line entry point for the independent BEAN LYF AI tools."""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import signal
import sys
from pathlib import Path

from .core import AppConfig, _atomic_write
from .hardware import detect_hardware
from .llama_server import LlamaCppServerConfig
from .models import ModelError, ModelManifest, sha256_file
from .runtime import InferenceRequest
from .system import LocalAIPlatform
from .training import (
    NGramModel,
    TrainingConfig,
    TrainingError,
    train_small_ngram,
    validate_jsonl,
)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="bean-ai", description="Independent local-first BEAN LYF AI platform")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("hardware", help="detect local CPU, memory and GPU resources")
    validate = sub.add_parser("validate-dataset", help="validate explicit train/validation JSONL data")
    validate.add_argument("dataset", type=Path)
    train = sub.add_parser("train-ngram", help="train a small statistical text baseline from local JSONL")
    train.add_argument("dataset", type=Path)
    train.add_argument("checkpoint", type=Path)
    train.add_argument("--model-id", required=True)
    train.add_argument("--license-id", required=True, help="operator-verified license identifier")
    train.add_argument("--source", required=True, help="dataset/model provenance source text")
    train.add_argument("--publisher", required=True)
    train.add_argument("--order", type=int, default=3)
    generate = sub.add_parser("generate-ngram", help="run actual inference using a trained n-gram checkpoint")
    generate.add_argument("checkpoint", type=Path)
    generate.add_argument("prompt")
    generate.add_argument("--max-tokens", type=int, default=80)
    generate.add_argument("--seed", type=int, default=0)
    infer = sub.add_parser("infer", help="run one local specialist through configured adapters")
    infer.add_argument("--data-dir", type=Path, required=True)
    infer.add_argument("--model-dir", type=Path, action="append", required=True)
    infer.add_argument("--specialist", required=True, choices=("RIISHE", "GIFTZ", "LAXII", "JAZMII", "NIIKI", "GANGZII"))
    infer.add_argument("--model-id", required=True)
    infer.add_argument("--prompt", required=True)
    infer.add_argument("--llama-cli", type=Path, help="legacy per-request llama-cli executable")
    infer.add_argument("--llama-server", type=Path, help="pinned local llama-server executable")
    infer.add_argument("--device-mode", choices=("cpu", "cuda"), default="cpu")
    infer.add_argument("--context-size", type=int, default=8192)
    infer.add_argument("--gpu-layers", type=int, default=0,
                       help="explicit CUDA layer offload count; required and positive in CUDA mode")
    infer.add_argument("--device-index", type=int, default=0)
    infer.add_argument("--runtime-log-dir", type=Path,
                       help="optional directory for unique llama-server stdout/stderr logs")
    infer.add_argument("--max-tokens", type=int, default=128)
    chat = sub.add_parser("chat", help="stream a RIISHE chat turn through a local llama-server")
    chat.add_argument("--data-dir", type=Path, required=True)
    chat.add_argument("--model-dir", type=Path, action="append", required=True)
    chat.add_argument("--llama-server", type=Path, required=True)
    chat.add_argument("--device-mode", choices=("cpu", "cuda"), default="cpu",
                      help="explicit CPU or NVIDIA CUDA execution; there is no implicit fallback")
    chat.add_argument("--context-size", type=int, default=8192,
                      help="explicit context allocation in tokens; must not exceed GGUF metadata")
    chat.add_argument("--gpu-layers", type=int, default=0,
                      help="explicit positive CUDA offload layer count; must be 0 in CPU mode")
    chat.add_argument("--device-index", type=int, default=0, help="detected NVIDIA CUDA device index")
    chat.add_argument("--runtime-log-dir", type=Path,
                      help="directory for unique llama-server stdout/stderr logs; keep it outside Git")
    chat.add_argument("--conversation-id", required=True)
    chat.add_argument("--model-id")
    chat.add_argument("--prompt", required=True)
    chat.add_argument("--system-prompt")
    chat.add_argument("--max-tokens", type=int, default=512)
    chat.add_argument("--temperature", type=float, default=0.7)
    chat.add_argument("--top-p", type=float, default=0.95)
    chat.add_argument("--seed", type=int)
    chat.add_argument("--persist-history", action="store_true",
                       help="explicitly approve loading and saving this conversation's local history")
    chat.add_argument("--timeout", type=float, default=180.0)
    serve = sub.add_parser("serve", help="run the authenticated loopback API for the BEAN LYF RIISHE UI")
    serve.add_argument("--data-dir", type=Path, required=True)
    serve.add_argument("--model-dir", type=Path, action="append", required=True)
    serve.add_argument("--llama-server", type=Path,
                       help="pinned local llama-server executable; omitted means RIISHE is unavailable")
    serve.add_argument("--device-mode", choices=("cpu", "cuda"), default="cpu")
    serve.add_argument("--context-size", type=int, default=8192)
    serve.add_argument("--gpu-layers", type=int, default=0)
    serve.add_argument("--device-index", type=int, default=0)
    serve.add_argument("--runtime-log-dir", type=Path)
    serve.add_argument("--timeout", type=float, default=180.0)
    serve.add_argument("--port", type=int, default=0)
    serve.add_argument("--connection-file", type=Path, required=True,
                       help="exclusive user-data JSON file containing this service's loopback URL and auth token")
    return parser


def _train(args: argparse.Namespace) -> int:
    manifest_path = args.checkpoint.with_name(args.checkpoint.name + ".bean-model.json")
    run_path = args.checkpoint.with_name(args.checkpoint.name + ".run.json")
    if args.checkpoint.exists() or manifest_path.exists() or run_path.exists():
        raise TrainingError("Refusing to overwrite an existing checkpoint, manifest, or experiment record")
    # Validate identity/provenance inputs before spending time on training.
    ModelManifest.from_dict({
        "model_id": args.model_id, "version": "validation", "model_file": args.checkpoint.name,
        "sha256": "0" * 64, "architecture": "count-based n-gram",
        "model_format": "bean-ai-ngram-json", "modalities": ["text"],
        "capabilities": ["small_statistical_demo"], "license_id": args.license_id,
        "source": args.source, "publisher": args.publisher, "runtime": "bean-ai-ngram",
        "minimum_ram_bytes": 1_048_576,
    })
    hardware = detect_hardware()
    if hardware.available_memory_bytes is None:
        raise TrainingError("Available system memory could not be measured; training admission is refused")
    result = train_small_ngram(
        args.dataset, args.checkpoint, TrainingConfig(order=args.order),
        available_memory_bytes=hardware.available_memory_bytes,
    )
    manifest = {
        "model_id": args.model_id, "version": result.model_version,
        "model_file": args.checkpoint.name, "sha256": sha256_file(args.checkpoint),
        "architecture": "count-based n-gram", "model_format": "bean-ai-ngram-json",
        "modalities": ["text"], "capabilities": ["small_statistical_demo"],
        "license_id": args.license_id, "source": args.source, "publisher": args.publisher,
        "runtime": "bean-ai-ngram", "minimum_ram_bytes": result.estimated_peak_memory_bytes,
        "minimum_vram_bytes": 0,
        "metadata": {"training_mode": result.training_mode, "dataset_sha256": result.dataset.sha256,
                     "dataset_examples": result.dataset.train_examples + result.dataset.validation_examples,
                     "validation_perplexity": result.validation_perplexity,
                     "estimated_peak_memory_bytes": result.estimated_peak_memory_bytes},
    }
    ModelManifest.from_dict(manifest)
    experiment = {
        "run_id": result.run_id, "status": result.status, "created_unix": __import__("time").time(),
        "training_mode": result.training_mode, "model_type": result.model_type,
        "dataset_path": str(result.dataset.path), "dataset_sha256": result.dataset.sha256,
        "train_examples": result.dataset.train_examples,
        "validation_examples": result.dataset.validation_examples,
        "training_config": {"order": args.order},
        "validation_perplexity": result.validation_perplexity,
        "memory_budget_bytes": result.memory_budget_bytes,
        "estimated_peak_memory_bytes": result.estimated_peak_memory_bytes,
        "checkpoint_path": str(result.checkpoint_path),
        "checkpoint_sha256": sha256_file(result.checkpoint_path),
        "model_version": result.model_version,
    }
    _atomic_write(manifest_path, (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode(), overwrite=False)
    _atomic_write(run_path, (json.dumps(experiment, ensure_ascii=False, indent=2) + "\n").encode(), overwrite=False)
    print(json.dumps({"status": result.status, "model_type": result.model_type,
                      "training_mode": result.training_mode, "run_id": result.run_id,
                      "dataset_sha256": result.dataset.sha256, "checkpoint": str(result.checkpoint_path),
                      "checkpoint_sha256": sha256_file(result.checkpoint_path),
                      "model_version": result.model_version,
                      "validation_perplexity": result.validation_perplexity,
                      "memory_budget_bytes": result.memory_budget_bytes,
                      "estimated_peak_memory_bytes": result.estimated_peak_memory_bytes,
                      "manifest": str(manifest_path),
                      "specialist_operational": False}, indent=2))
    return 0


def _server_config(args: argparse.Namespace) -> LlamaCppServerConfig | None:
    executable = getattr(args, "llama_server", None)
    if executable is None:
        return None
    return LlamaCppServerConfig(
        executable=executable, device_mode=args.device_mode, context_size=args.context_size,
        gpu_layers=args.gpu_layers, device_index=args.device_index,
        request_timeout_seconds=getattr(args, "timeout", 180.0),
        log_dir=getattr(args, "runtime_log_dir", None),
    )


async def _infer(args: argparse.Namespace) -> int:
    config = AppConfig(args.data_dir, tuple(args.model_dir))
    platform = LocalAIPlatform(config, llama_cli=args.llama_cli, llama_server=_server_config(args))
    await platform.start()
    try:
        route = platform.router.resolve(args.specialist, platform.registry, platform.runtime._backends.keys())
        if route.model is None:
            print(json.dumps({"status": route.status, "reason": route.reason}), file=sys.stderr)
            return 3
        request = InferenceRequest(route.model.manifest.model_id, args.prompt, args.max_tokens,
                                   1.0 if route.model.manifest.runtime == "bean-ai-ngram" else 0.7)
        async for event in platform.stream(args.specialist, request):
            if event.kind == "token":
                print(event.text, end="", flush=True)
            elif event.kind == "done":
                print("\n" + json.dumps({"status": "inference_completed", "specialist": args.specialist,
                                         "model_id": event.model_id, "metadata": event.metadata}), file=sys.stderr)
        return 0
    finally:
        await platform.close()



async def _chat(args: argparse.Namespace) -> int:
    config = AppConfig(args.data_dir, tuple(args.model_dir))
    platform = LocalAIPlatform(config, llama_server=_server_config(args))
    await platform.start()
    try:
        route = platform.router.resolve("RIISHE", platform.registry, platform.runtime._backends.keys())
        if route.model is None:
            print(json.dumps({"status": route.status, "reason": route.reason}), file=sys.stderr)
            return 3
        model_id = args.model_id or route.model.manifest.model_id
        if model_id != route.model.manifest.model_id:
            raise ValueError("--model-id must select the unique configured RIISHE model")
        async for event in platform.stream_chat(
            conversation_id=args.conversation_id, prompt=args.prompt, model_id=model_id,
            max_tokens=args.max_tokens, temperature=args.temperature, top_p=args.top_p,
            seed=args.seed, system_prompt=args.system_prompt,
            user_approved_history=args.persist_history,
        ):
            if event.kind == "token":
                print(event.text, end="", flush=True)
            elif event.kind == "done":
                print("\n" + json.dumps({"status": "chat_completed", "specialist": "RIISHE",
                                          "model_id": event.model_id, "metadata": event.metadata}), file=sys.stderr)
        return 0
    finally:
        await platform.close()


async def _serve(args: argparse.Namespace) -> int:
    if not 0 <= args.port <= 65535:
        raise ValueError("--port must be between 0 and 65535")
    config = AppConfig(args.data_dir, tuple(args.model_dir))
    platform = LocalAIPlatform(config, llama_server=_server_config(args))
    await platform.start()
    connection_path = args.connection_file.expanduser().resolve()
    token = ""
    try:
        rpc = platform.start_rpc(port=args.port)
        token = rpc.token
        connection_path.parent.mkdir(parents=True, exist_ok=True)
        connection = {"schema": 1, "url": rpc.address, "token": token}
        _atomic_write(
            connection_path,
            (json.dumps(connection, separators=(",", ":")) + "\n").encode("utf-8"),
            overwrite=False,
        )
        print(json.dumps({"status": "service_started", "address": rpc.address,
                          "connection_file": str(connection_path), "local_only": True}), flush=True)
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        stop_signals = [signal.SIGINT, signal.SIGTERM]
        if os.name == "nt" and hasattr(signal, "SIGBREAK"):
            stop_signals.append(signal.SIGBREAK)

        def request_stop(*_args: object) -> None:
            loop.call_soon_threadsafe(stop.set)

        for signum in stop_signals:
            try:
                loop.add_signal_handler(signum, stop.set)
            except (NotImplementedError, RuntimeError, ValueError):
                # Windows' Proactor loop does not implement add_signal_handler;
                # keep console shutdown orderly through Python's signal API.
                try:
                    signal.signal(signum, request_stop)
                except (OSError, RuntimeError, ValueError):
                    pass
        await stop.wait()
        return 0
    finally:
        await platform.close()
        try:
            saved = json.loads(connection_path.read_text(encoding="utf-8"))
            if token and saved.get("token") == token:
                connection_path.unlink()
        except (OSError, UnicodeError, json.JSONDecodeError, AttributeError):
            pass


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.command == "hardware":
            print(json.dumps(detect_hardware().to_dict(), indent=2))
            return 0
        if args.command == "validate-dataset":
            report, _ = validate_jsonl(args.dataset)
            print(json.dumps({"status": "valid", "sha256": report.sha256,
                              "bytes": report.bytes_read, "train_examples": report.train_examples,
                              "validation_examples": report.validation_examples,
                              "vocabulary_tokens": report.vocabulary_tokens}, indent=2))
            return 0
        if args.command == "train-ngram":
            return _train(args)
        if args.command == "generate-ngram":
            model = NGramModel.load(args.checkpoint)
            print(model.generate(args.prompt, args.max_tokens, args.seed))
            return 0
        if args.command == "infer":
            return asyncio.run(_infer(args))
        if args.command == "chat":
            return asyncio.run(_chat(args))
        if args.command == "serve":
            return asyncio.run(_serve(args))
    except (ModelError, TrainingError, ValueError, OSError, RuntimeError) as exc:
        print(f"bean-ai: {exc}", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
