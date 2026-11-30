"""Command-line entry point for the independent BEAN LYF AI tools."""
from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

from .core import AppConfig, _atomic_write
from .hardware import detect_hardware
from .models import ModelError, ModelManifest, sha256_file
from .system import LocalAIPlatform
from .training import NGramModel, TrainingConfig, TrainingError, train_small_ngram, validate_jsonl
from .runtime import InferenceRequest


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
    infer.add_argument("--llama-cli", type=Path)
    infer.add_argument("--max-tokens", type=int, default=128)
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


async def _infer(args: argparse.Namespace) -> int:
    config = AppConfig(args.data_dir, tuple(args.model_dir))
    platform = LocalAIPlatform(config, llama_cli=args.llama_cli)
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
    except (ModelError, TrainingError, ValueError, OSError, RuntimeError) as exc:
        print(f"bean-ai: {exc}", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
