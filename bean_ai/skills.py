"""Versioned declarative agent skills; skills are data/instructions, never code."""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable


class SkillError(ValueError):
    pass


_SKILL_ID = re.compile(r"^[a-z0-9][a-z0-9._-]{1,95}$")


@dataclass(frozen=True, slots=True)
class Skill:
    skill_id: str
    version: str
    name: str
    description: str
    instructions: str
    modality: str
    required_permissions: tuple[str, ...] = ()
    tools: tuple[str, ...] = ()
    sha256: str = ""

    def canonical_digest(self) -> str:
        document = asdict(self)
        document["sha256"] = ""
        payload = json.dumps(document, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(payload).hexdigest()

    def validate(self) -> None:
        if not _SKILL_ID.fullmatch(self.skill_id):
            raise SkillError("skill_id must be a lowercase safe identifier")
        if not self.version or len(self.version) > 64:
            raise SkillError("skill version is required and bounded")
        if not self.name.strip() or len(self.name) > 120:
            raise SkillError("skill name must contain 1-120 characters")
        if not self.description.strip() or len(self.description) > 1000:
            raise SkillError("skill description must contain 1-1000 characters")
        if not self.instructions.strip() or len(self.instructions) > 16_384:
            raise SkillError("skill instructions must contain 1-16384 characters")
        if self.modality not in {"text", "image", "audio", "video", "3d"}:
            raise SkillError("unsupported skill modality")
        if any(not isinstance(value, str) or not value for value in self.required_permissions):
            raise SkillError("skill permissions must be non-empty strings")
        if any(not isinstance(value, str) or not value for value in self.tools):
            raise SkillError("skill tool identifiers must be non-empty strings")
        if len(set(self.required_permissions)) != len(self.required_permissions):
            raise SkillError("skill permissions must be unique")
        if len(set(self.tools)) != len(self.tools):
            raise SkillError("skill tool identifiers must be unique")
        expected = self.canonical_digest()
        if self.sha256 and self.sha256 != expected:
            raise SkillError("skill content SHA-256 mismatch")

    def verified(self) -> "Skill":
        self.validate()
        return Skill(**{**asdict(self), "sha256": self.canonical_digest()})


class SkillRegistry:
    def __init__(self) -> None:
        self._skills: dict[tuple[str, str], Skill] = {}

    def register(self, skill: Skill) -> Skill:
        stored = skill.verified()
        key = (stored.skill_id, stored.version)
        existing = self._skills.get(key)
        if existing and existing != stored:
            raise SkillError("skill version already exists with different content")
        self._skills[key] = stored
        return stored

    def load_json(self, path: Path) -> Skill:
        try:
            raw = json.loads(Path(path).read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                raise SkillError("skill manifest must be a JSON object")
            allowed = {"skill_id", "version", "name", "description", "instructions", "modality",
                       "required_permissions", "tools", "sha256"}
            if set(raw) - allowed or not {"skill_id", "version", "name", "description", "instructions", "modality"} <= raw.keys():
                raise SkillError("skill manifest fields are incomplete or unsupported")
            permissions = raw.get("required_permissions", [])
            tools = raw.get("tools", [])
            if not isinstance(permissions, list) or not isinstance(tools, list):
                raise SkillError("required_permissions and tools must be JSON arrays")
            skill = Skill(
                raw["skill_id"], raw["version"], raw["name"], raw["description"], raw["instructions"],
                raw["modality"], tuple(permissions), tuple(tools), raw.get("sha256", ""),
            )
        except (OSError, UnicodeError, json.JSONDecodeError, TypeError) as exc:
            raise SkillError(f"could not read skill manifest: {exc}") from exc
        return self.register(skill)

    def get(self, skill_id: str, version: str | None = None) -> Skill:
        matches = [skill for (sid, ver), skill in self._skills.items()
                   if sid == skill_id and (version is None or ver == version)]
        if not matches:
            raise SkillError(f"skill is not registered: {skill_id}")
        if version is None and len(matches) > 1:
            raise SkillError("multiple versions registered; select a version explicitly")
        return matches[0]

    def resolve(self, skill_ids: Iterable[str], *, allowed_tools: Iterable[str],
                granted_permissions: Iterable[str]) -> tuple[Skill, ...]:
        tool_set, grants = set(allowed_tools), set(granted_permissions)
        result = []
        for skill_id in skill_ids:
            skill = self.get(skill_id)
            if not set(skill.tools) <= tool_set:
                raise SkillError(f"agent is not allowed to use every tool required by skill {skill_id}")
            if not set(skill.required_permissions) <= grants:
                raise SkillError(f"required permissions for skill {skill_id} were not granted")
            result.append(skill)
        return tuple(result)

    def list_skills(self) -> tuple[Skill, ...]:
        return tuple(self._skills[key] for key in sorted(self._skills))
