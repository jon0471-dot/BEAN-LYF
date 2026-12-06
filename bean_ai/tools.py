"""Typed, allow-listed in-process tools with explicit grants and digest-only audit."""
from __future__ import annotations

import hashlib
import json
import os
import stat
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from .agents import Agent
from .memory import MemoryStore


class ToolError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class ToolSpec:
    tool_id: str
    description: str
    input_schema: dict[str, Any]
    output_schema: dict[str, Any]
    required_permissions: frozenset[str]
    handler: Callable[[dict[str, Any]], Any]

    def __post_init__(self) -> None:
        if not self.tool_id or len(self.tool_id) > 96 or not callable(self.handler):
            raise ValueError("tool_id and callable handler are required")
        if len(self.description) > 512:
            raise ValueError("tool description exceeds 512 characters")
        _validate_schema_definition(self.input_schema)
        _validate_schema_definition(self.output_schema)
        if any(not item or len(item) > 96 for item in self.required_permissions):
            raise ValueError("tool permission identifiers must be non-empty and bounded")


@dataclass(frozen=True, slots=True)
class ToolResult:
    status: str
    value: Any = None
    error: str = ""
    audit_id: str = ""


def _validate_schema_definition(schema: dict[str, Any]) -> None:
    if not isinstance(schema, dict) or schema.get("type") not in {"object", "array", "string", "integer", "number", "boolean", "null"}:
        raise ValueError("only the documented JSON Schema type subset is supported")
    if schema["type"] == "object":
        properties = schema.get("properties", {})
        required = schema.get("required", [])
        if not isinstance(properties, dict) or not isinstance(required, list) or any(key not in properties for key in required):
            raise ValueError("invalid object schema properties/required")
        for child in properties.values():
            _validate_schema_definition(child)
    if schema["type"] == "array":
        _validate_schema_definition(schema.get("items", {}))


def validate_value(value: Any, schema: dict[str, Any], path: str = "$", depth: int = 0) -> None:
    if depth > 32:
        raise ToolError(f"{path}: value nesting exceeds limit")
    expected = schema["type"]
    valid = {
        "object": isinstance(value, dict),
        "array": isinstance(value, list),
        "string": isinstance(value, str),
        "integer": type(value) is int,
        "number": type(value) in (int, float) and type(value) is not bool,
        "boolean": type(value) is bool,
        "null": value is None,
    }[expected]
    if not valid:
        raise ToolError(f"{path}: expected {expected}")
    if "enum" in schema and value not in schema["enum"]:
        raise ToolError(f"{path}: value is not in the allowed enum")
    if expected == "string":
        if len(value) < schema.get("minLength", 0) or len(value) > schema.get("maxLength", 1_000_000):
            raise ToolError(f"{path}: string length is outside allowed bounds")
    elif expected in {"integer", "number"}:
        if "minimum" in schema and value < schema["minimum"]:
            raise ToolError(f"{path}: value is below minimum")
        if "maximum" in schema and value > schema["maximum"]:
            raise ToolError(f"{path}: value is above maximum")
    elif expected == "object":
        properties = schema.get("properties", {})
        missing = set(schema.get("required", [])) - value.keys()
        extra = value.keys() - properties.keys()
        if missing:
            raise ToolError(f"{path}: missing required keys {sorted(missing)}")
        if extra and schema.get("additionalProperties", False) is False:
            raise ToolError(f"{path}: unsupported keys {sorted(extra)}")
        for key, child in properties.items():
            if key in value:
                validate_value(value[key], child, f"{path}.{key}", depth + 1)
    elif expected == "array":
        if len(value) > schema.get("maxItems", 10000):
            raise ToolError(f"{path}: array exceeds maxItems")
        for index, item in enumerate(value):
            validate_value(item, schema["items"], f"{path}[{index}]", depth + 1)


class ToolRegistry:
    def __init__(self, memory: MemoryStore, max_input_bytes: int = 1_048_576,
                 max_output_bytes: int = 1_048_576):
        self.memory = memory
        self.max_input_bytes = max_input_bytes
        self.max_output_bytes = max_output_bytes
        self._tools: dict[str, ToolSpec] = {}

    def register(self, spec: ToolSpec) -> None:
        if spec.tool_id in self._tools:
            raise ToolError(f"Duplicate tool ID: {spec.tool_id}")
        self._tools[spec.tool_id] = spec

    def list_tools(self) -> tuple[dict[str, Any], ...]:
        return tuple({"tool_id": spec.tool_id, "description": spec.description,
                      "input_schema": spec.input_schema, "output_schema": spec.output_schema,
                      "required_permissions": sorted(spec.required_permissions)}
                     for spec in self._tools.values())

    def execute(self, agent: Agent, tool_id: str, arguments: dict[str, Any],
                granted_permissions: frozenset[str] = frozenset()) -> ToolResult:
        audit_id = uuid.uuid4().hex
        input_bytes = _canonical_bytes(arguments)
        input_digest = hashlib.sha256(input_bytes).hexdigest()
        try:
            if len(input_bytes) > self.max_input_bytes:
                raise ToolError("Tool input exceeds configured limit")
            if tool_id not in agent.allowed_tools:
                raise ToolError("Agent is not allow-listed for this tool")
            spec = self._tools.get(tool_id)
            if spec is None:
                raise ToolError("Tool is not registered")
            needed = spec.required_permissions
            if not needed <= set(agent.permissions) or not needed <= set(granted_permissions):
                raise ToolError("Required permissions were not explicitly granted for this invocation")
            validate_value(arguments, spec.input_schema)
            value = spec.handler(arguments)
            validate_value(value, spec.output_schema)
            output_bytes = _canonical_bytes(value)
            if len(output_bytes) > self.max_output_bytes:
                raise ToolError("Tool output exceeds configured limit")
            output_digest = hashlib.sha256(output_bytes).hexdigest()
            self.memory.audit_tool(audit_id, agent.agent_id, tool_id, "success", input_digest, output_digest)
            return ToolResult("success", value=value, audit_id=audit_id)
        except Exception as exc:
            message = str(exc)[:2048]
            self.memory.audit_tool(audit_id, agent.agent_id, tool_id, "error", input_digest,
                                   hashlib.sha256(b"").hexdigest(), message)
            return ToolResult("error", error=message, audit_id=audit_id)


def _canonical_bytes(value: Any) -> bytes:
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
    except (TypeError, ValueError) as exc:
        raise ToolError(f"Tool data is not valid JSON: {exc}") from exc


class SafeFileReader:
    """Read-only helper constrained to one operator-approved workspace root."""

    def __init__(self, root: Path, max_bytes: int = 1_048_576):
        self.root = Path(root).resolve(strict=True)
        if not self.root.is_dir() or max_bytes <= 0:
            raise ValueError("root directory and positive max_bytes are required")
        self.max_bytes = max_bytes

    def read_text(self, relative_path: str) -> dict[str, str]:
        candidate = (self.root / relative_path).resolve(strict=True)
        try:
            candidate.relative_to(self.root)
        except ValueError as exc:
            raise ToolError("File path escapes the approved workspace root") from exc
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        descriptor = -1
        try:
            descriptor = os.open(candidate, flags)
            info = os.fstat(descriptor)
            if not stat.S_ISREG(info.st_mode) or info.st_size > self.max_bytes:
                raise ToolError("File is not regular or exceeds the read limit")
            with os.fdopen(descriptor, "rb", closefd=True) as stream:
                descriptor = -1
                data = stream.read(self.max_bytes + 1)
            if len(data) > self.max_bytes:
                raise ToolError("File grew beyond the read limit while being read")
            return {"text": data.decode("utf-8")}
        except (OSError, UnicodeError) as exc:
            raise ToolError(f"Could not read approved UTF-8 file: {exc}") from exc
        finally:
            if descriptor >= 0:
                os.close(descriptor)
