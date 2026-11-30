"""JSONL dataset validation and a real, deliberately small n-gram trainer.

This statistical baseline trains from local text counts; it is not a neural
foundation model, pretrained-model fine-tune, or claim of broad intelligence.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import re
import threading
import time
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable

from .core import _atomic_write
from .hardware import detect_hardware


class TrainingError(RuntimeError):
    pass


class TrainingCancelled(TrainingError):
    pass


@dataclass(frozen=True, slots=True)
class DatasetExample:
    text: str
    split: str
    line_number: int


@dataclass(frozen=True, slots=True)
class DatasetReport:
    path: Path
    sha256: str
    bytes_read: int
    train_examples: int
    validation_examples: int
    vocabulary_tokens: int


@dataclass(frozen=True, slots=True)
class TrainingConfig:
    order: int = 3
    max_examples: int = 1_000_000
    max_unique_ngrams: int = 2_000_000
    max_dataset_bytes: int = 32 * 1024 * 1024
    max_memory_bytes: int = 512 * 1024 * 1024

    def __post_init__(self) -> None:
        if type(self.order) is not int or not 1 <= self.order <= 5:
            raise ValueError("n-gram order must be an integer from 1 to 5")
        if type(self.max_examples) is not int or not 2 <= self.max_examples <= 10_000_000:
            raise ValueError("max_examples must be from 2 to 10,000,000")
        if type(self.max_unique_ngrams) is not int or not 1 <= self.max_unique_ngrams <= 10_000_000:
            raise ValueError("max_unique_ngrams must be from 1 to 10,000,000")
        for name, value in (("max_dataset_bytes", self.max_dataset_bytes),
                            ("max_memory_bytes", self.max_memory_bytes)):
            if type(value) is not int or value <= 0:
                raise ValueError(f"{name} must be a positive integer")


_TOKEN = re.compile(r"\w+|[^\w\s]", re.UNICODE)


def tokenize(text: str) -> list[str]:
    return [token.casefold() for token in _TOKEN.findall(text)]


def validate_jsonl(path: Path, max_bytes: int = 256 * 1024 * 1024,
                   max_line_bytes: int = 65_536, max_examples: int | None = None,
                   memory_budget_bytes: int | None = None) -> tuple[DatasetReport, tuple[DatasetExample, ...]]:
    if max_bytes <= 0 or max_line_bytes <= 0:
        raise ValueError("dataset size limits must be positive")
    if max_examples is not None and (type(max_examples) is not int or max_examples <= 0):
        raise ValueError("max_examples must be a positive integer")
    if memory_budget_bytes is not None and (type(memory_budget_bytes) is not int or memory_budget_bytes <= 0):
        raise ValueError("memory_budget_bytes must be a positive integer")
    path = Path(path).resolve(strict=True)
    if not path.is_file():
        raise TrainingError("Dataset path is not a regular file")
    size = path.stat().st_size
    if size > max_bytes:
        raise TrainingError(f"Dataset exceeds maximum size of {max_bytes} bytes")
    digest = hashlib.sha256()
    examples: list[DatasetExample] = []
    vocabulary: set[str] = set()
    train_count = validation_count = 0
    bytes_seen = 0
    with path.open("rb") as stream:
        for line_number, raw in enumerate(stream, 1):
            bytes_seen += len(raw)
            digest.update(raw)
            if not raw.strip():
                raise TrainingError(f"Dataset line {line_number} is blank")
            if len(raw) > max_line_bytes:
                raise TrainingError(f"Dataset line {line_number} exceeds {max_line_bytes} bytes")
            try:
                value = json.loads(raw)
            except (UnicodeError, json.JSONDecodeError) as exc:
                raise TrainingError(f"Dataset line {line_number} is invalid JSON/UTF-8: {exc}") from exc
            if not isinstance(value, dict) or set(value) != {"text", "split"}:
                raise TrainingError(f"Dataset line {line_number} must contain exactly text and split")
            text, split = value["text"], value["split"]
            if not isinstance(text, str) or not text.strip() or len(text) > 32_768:
                raise TrainingError(f"Dataset line {line_number} has empty or oversized text")
            if not isinstance(split, str) or split not in {"train", "validation"}:
                raise TrainingError(f"Dataset line {line_number} split must be train or validation")
            tokens = tokenize(text)
            if not tokens:
                raise TrainingError(f"Dataset line {line_number} contains no tokens")
            if max_examples is not None and len(examples) >= max_examples:
                raise TrainingError(f"Dataset exceeds maximum of {max_examples} examples")
            new_tokens = set(tokens)
            next_vocab_size = len(vocabulary) + len(new_tokens - vocabulary)
            estimate = bytes_seen * 2 + (len(examples) + 1) * 512 + next_vocab_size * 128
            if memory_budget_bytes is not None and estimate > memory_budget_bytes:
                raise TrainingError(
                    f"Dataset validation memory estimate {estimate} exceeds admitted budget {memory_budget_bytes}"
                )
            vocabulary.update(tokens)
            examples.append(DatasetExample(text, split, line_number))
            if split == "train":
                train_count += 1
            else:
                validation_count += 1
    if train_count == 0 or validation_count == 0:
        raise TrainingError("Dataset requires explicit, non-empty train and validation splits")
    report = DatasetReport(path, digest.hexdigest(), size, train_count, validation_count, len(vocabulary))
    return report, tuple(examples)


@dataclass(slots=True)
class NGramModel:
    order: int
    transitions: dict[tuple[str, ...], Counter[str]]
    vocabulary: tuple[str, ...]
    model_version: str
    dataset_sha256: str

    def _distribution(self, context: tuple[str, ...]) -> Counter[str] | None:
        for length in range(min(self.order - 1, len(context)), -1, -1):
            key = context[-length:] if length else ()
            found = self.transitions.get(key)
            if found:
                return found
        return None

    def generate(self, prompt: str = "", max_tokens: int = 80, seed: int = 0) -> str:
        if type(max_tokens) is not int or not 1 <= max_tokens <= 4096:
            raise ValueError("max_tokens must be from 1 to 4096")
        rng = random.Random(seed)
        prefix = tokenize(prompt)
        context = tuple((["<bos>"] * (self.order - 1) + prefix)[-(self.order - 1):]) if self.order > 1 else ()
        generated: list[str] = []
        for _ in range(max_tokens):
            distribution = self._distribution(context)
            if not distribution:
                break
            candidates = sorted(distribution.items())
            threshold = rng.randrange(sum(count for _, count in candidates))
            selected = candidates[-1][0]
            for token, count in candidates:
                if threshold < count:
                    selected = token
                    break
                threshold -= count
            if selected == "<eos>":
                break
            generated.append(selected)
            if self.order > 1:
                context = (context + (selected,))[-(self.order - 1):]
        return _join_tokens(generated)

    def perplexity(self, examples: Iterable[str], alpha: float = 0.1) -> float:
        if alpha <= 0:
            raise ValueError("alpha must be positive")
        total_log_loss = 0.0
        token_count = 0
        vocab_size = max(1, len(self.vocabulary) + 1)
        for text in examples:
            tokens = tokenize(text)
            sequence = ["<bos>"] * (self.order - 1) + tokens + ["<eos>"]
            for index in range(self.order - 1, len(sequence)):
                target = sequence[index]
                context = tuple(sequence[max(0, index - self.order + 1):index])
                distribution = self._distribution(context) or Counter()
                denominator = sum(distribution.values()) + alpha * vocab_size
                probability = (distribution.get(target, 0) + alpha) / denominator
                total_log_loss -= math.log(probability)
                token_count += 1
        return math.exp(total_log_loss / max(1, token_count))

    def to_payload(self) -> dict[str, Any]:
        rows = [
            {"context": list(context), "next": token, "count": int(count)}
            for context, distribution in sorted(self.transitions.items())
            for token, count in sorted(distribution.items())
        ]
        return {
            "schema": 1, "model_type": "small_statistical_ngram", "order": self.order,
            "vocabulary": list(self.vocabulary), "transitions": rows,
            "dataset_sha256": self.dataset_sha256, "model_version": self.model_version,
        }

    def save(self, path: Path, *, overwrite: bool = False) -> str:
        path = Path(path)
        if path.exists() and not overwrite:
            raise TrainingError(f"Checkpoint already exists; choose a new versioned path: {path}")
        payload = self.to_payload()
        canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        digest = hashlib.sha256(canonical).hexdigest()
        envelope = {"payload": payload, "checkpoint_sha256": digest}
        _atomic_write(
            Path(path), (json.dumps(envelope, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8"),
            overwrite=overwrite,
        )
        return digest

    @classmethod
    def load(cls, path: Path) -> "NGramModel":
        try:
            envelope = json.loads(Path(path).read_text(encoding="utf-8"))
            payload = envelope["payload"]
            claimed = envelope["checkpoint_sha256"]
        except (OSError, UnicodeError, json.JSONDecodeError, KeyError, TypeError) as exc:
            raise TrainingError(f"Cannot read checkpoint: {exc}") from exc
        if not isinstance(payload, dict) or not isinstance(claimed, str):
            raise TrainingError("Checkpoint envelope is invalid")
        canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        actual = hashlib.sha256(canonical).hexdigest()
        if claimed != actual:
            raise TrainingError("Checkpoint integrity failure: SHA-256 mismatch")
        if type(payload.get("schema")) is not int or payload.get("schema") != 1 or payload.get("model_type") != "small_statistical_ngram":
            raise TrainingError("Unsupported checkpoint format")
        order = payload.get("order")
        if type(order) is not int or not 1 <= order <= 5:
            raise TrainingError("Invalid checkpoint n-gram order")
        transitions: dict[tuple[str, ...], Counter[str]] = defaultdict(Counter)
        for row in payload.get("transitions", []):
            if (not isinstance(row, dict) or not isinstance(row.get("context"), list)
                    or not isinstance(row.get("next"), str) or type(row.get("count")) is not int
                    or row["count"] <= 0 or len(row["context"]) != order - 1):
                raise TrainingError("Invalid checkpoint transition")
            transitions[tuple(row["context"])][row["next"]] += row["count"]
        vocabulary = payload.get("vocabulary")
        if not isinstance(vocabulary, list) or any(not isinstance(token, str) for token in vocabulary):
            raise TrainingError("Invalid checkpoint vocabulary")
        return cls(order, dict(transitions), tuple(vocabulary), payload["model_version"], payload["dataset_sha256"])


@dataclass(frozen=True, slots=True)
class TrainingResult:
    run_id: str
    status: str
    dataset: DatasetReport
    checkpoint_path: Path
    checkpoint_sha256: str
    model_version: str
    validation_perplexity: float
    memory_budget_bytes: int
    estimated_peak_memory_bytes: int
    model_type: str = "small_statistical_ngram"
    training_mode: str = "from_scratch_small_statistical_model"


def train_small_ngram(dataset_path: Path, checkpoint_path: Path, config: TrainingConfig = TrainingConfig(),
                      cancel: threading.Event | None = None,
                      progress: Callable[[int, int], None] | None = None,
                      available_memory_bytes: int | None = None) -> TrainingResult:
    run_id = uuid.uuid4().hex
    if Path(checkpoint_path).exists():
        raise TrainingError(f"Checkpoint already exists; choose a new versioned path: {checkpoint_path}")
    if cancel and cancel.is_set():
        raise TrainingCancelled("Training cancelled before dataset validation")
    if available_memory_bytes is None:
        available_memory_bytes = detect_hardware().available_memory_bytes
    if type(available_memory_bytes) is not int or available_memory_bytes <= 0:
        raise TrainingError("Available system memory is unknown; training admission is refused.")
    memory_budget = min(config.max_memory_bytes, available_memory_bytes)
    report, examples = validate_jsonl(
        dataset_path, max_bytes=config.max_dataset_bytes, max_examples=config.max_examples,
        memory_budget_bytes=memory_budget,
    )
    initial_estimate = report.bytes_read * 2 + len(examples) * 512 + report.vocabulary_tokens * 128
    if initial_estimate > memory_budget:
        raise TrainingError("Validated dataset staging estimate exceeds the admitted memory budget")
    train_examples = [item for item in examples if item.split == "train"]
    validation_examples = [item for item in examples if item.split == "validation"]
    mutable: dict[tuple[str, ...], Counter[str]] = defaultdict(Counter)
    unique_transitions = 0
    for number, example in enumerate(train_examples, 1):
        if cancel and cancel.is_set():
            raise TrainingCancelled("Training cancelled before checkpoint creation")
        tokens = ["<bos>"] * (config.order - 1) + tokenize(example.text) + ["<eos>"]
        for index in range(config.order - 1, len(tokens)):
            context = tuple(tokens[max(0, index - config.order + 1):index])
            next_token = tokens[index]
            distribution = mutable.get(context)
            if distribution is None or next_token not in distribution:
                projected_unique = unique_transitions + 1
                if projected_unique > config.max_unique_ngrams:
                    raise TrainingError("Training exceeded max_unique_ngrams resource bound")
                estimated_peak = initial_estimate + projected_unique * 384
                if estimated_peak > memory_budget:
                    raise TrainingError(
                        f"Training memory estimate {estimated_peak} exceeds measured/admitted budget {memory_budget}."
                    )
                unique_transitions = projected_unique
            mutable[context][next_token] += 1
        if progress:
            progress(number, len(train_examples))
    vocabulary = tuple(sorted({token for item in train_examples for token in tokenize(item.text)}))
    if not vocabulary:
        raise TrainingError("Training split contains no tokens")
    provisional = NGramModel(config.order, dict(mutable), vocabulary, "", report.sha256)
    perplexity = provisional.perplexity((item.text for item in validation_examples))
    payload_for_version = json.dumps(provisional.to_payload(), sort_keys=True, separators=(",", ":")).encode()
    provisional.model_version = "0.1.0-" + hashlib.sha256(payload_for_version).hexdigest()[:12]
    if cancel and cancel.is_set():
        raise TrainingCancelled("Training cancelled before checkpoint creation")
    checkpoint_hash = provisional.save(checkpoint_path)
    return TrainingResult(
        run_id, "completed", report, Path(checkpoint_path), checkpoint_hash,
        provisional.model_version, perplexity, memory_budget,
        initial_estimate + unique_transitions * 384,
    )


def _join_tokens(tokens: list[str]) -> str:
    output = ""
    no_space_before = set(".,!?;:%)]}")
    no_space_after = set("([{\"")
    for token in tokens:
        if not output:
            output = token
        elif token in no_space_before or output[-1] in no_space_after:
            output += token
        else:
            output += " " + token
    return output
