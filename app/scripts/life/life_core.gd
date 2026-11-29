extends RefCounted
## AI Life Core foundation: renderer-independent data contracts.
## This module defines identity, memory, behaviour, instinct, goals,
## perception, decision and learning structures. It does NOT simulate
## consciousness, sentience or real emotions; all states are computational.
## Simulation entry points return explicit "not implemented" until a later
## milestone provides a real, tested implementation.
const Blueprint = preload("res://scripts/forge/blueprint.gd")

const AUTONOMY_LEVELS := ["none", "supervised", "autonomous"]
const MEMORY_KINDS := ["experience", "preference", "relationship", "skill"]

static func identity(blueprint: Dictionary) -> Dictionary:
	return {
		"id": blueprint.get("id", ""),
		"name": blueprint.get("name", "Untitled"),
		"description": blueprint.get("description", ""),
		"created_from": "blueprint",
		"schema": 1,
	}

static func memory_entry(kind: String, text: String, tick: int) -> Dictionary:
	return {"kind": kind, "text": text, "tick": tick}

static func validate_memory(memory: Dictionary) -> String:
	if typeof(memory) != TYPE_DICTIONARY:
		return "Memory must be an object."
	if not memory.has_all(["identity_id", "entries", "autonomy"]):
		return "Missing memory fields."
	if not Blueprint.valid_id(memory.identity_id):
		return "Invalid identity reference."
	if memory.autonomy not in AUTONOMY_LEVELS:
		return "Invalid autonomy level."
	if typeof(memory.entries) != TYPE_ARRAY or memory.entries.size() > 512:
		return "Invalid memory entries."
	for entry in memory.entries:
		if typeof(entry) != TYPE_DICTIONARY or not entry.has_all(["kind", "text", "tick"]):
			return "Invalid memory entry."
		if entry.kind not in MEMORY_KINDS:
			return "Invalid memory kind."
		if typeof(entry.text) != TYPE_STRING or entry.text.length() > 512:
			return "Memory text must be short text."
		if typeof(entry.tick) != TYPE_INT or entry.tick < 0:
			return "Memory tick must be a non-negative integer."
	return ""

static func instincts() -> Dictionary:
	return {"curiosity": 0.5, "caution": 0.5, "sociability": 0.5, "energy": 0.5}

static func validate_instincts(value: Dictionary) -> String:
	for key in ["curiosity", "caution", "sociability", "energy"]:
		if not value.has(key) or not Blueprint.numeric(value[key], 0.0, 1.0):
			return "Instinct '%s' must be 0-1." % key
	return ""

static func goal(id: String, text: String, priority: float) -> Dictionary:
	return {"id": id, "text": text, "priority": priority, "status": "active"}

static func validate_goals(goals: Array) -> String:
	if goals.size() > 32:
		return "Too many goals."
	for g in goals:
		if typeof(g) != TYPE_DICTIONARY or not g.has_all(["id", "text", "priority", "status"]):
			return "Invalid goal."
		if typeof(g.text) != TYPE_STRING or g.text.is_empty() or g.text.length() > 256:
			return "Goal text must be 1-256 characters."
		if not Blueprint.numeric(g.priority, 0.0, 1.0):
			return "Goal priority must be 0-1."
		if g.status not in ["active", "paused", "complete"]:
			return "Invalid goal status."
	return ""

## Perception contract: what an entity can sense. Data shape only.
static func perception() -> Dictionary:
	return {"visible_objects": [], "nearby_entities": [], "conditions": {"light": 0.5, "temperature": 0.5, "humidity": 0.5}}

static func validate_perception(value: Dictionary) -> String:
	if typeof(value) != TYPE_DICTIONARY or not value.has_all(["visible_objects", "nearby_entities", "conditions"]):
		return "Invalid perception."
	if typeof(value.visible_objects) != TYPE_ARRAY or typeof(value.nearby_entities) != TYPE_ARRAY:
		return "Invalid perception lists."
	if typeof(value.conditions) != TYPE_DICTIONARY:
		return "Invalid perception conditions."
	return ""

## Behaviour contract: a single proposed action. Never executed here.
const BEHAVIOUR_ACTIONS := ["idle", "move_to", "interact", "rest", "explore"]

static func behaviour(action: String, target_id: String = "") -> Dictionary:
	return {"action": action, "target_id": target_id, "tick": 0}

static func validate_behaviour(value: Dictionary) -> String:
	if typeof(value) != TYPE_DICTIONARY or not value.has_all(["action", "target_id", "tick"]):
		return "Invalid behaviour."
	if value.action not in BEHAVIOUR_ACTIONS:
		return "Invalid behaviour action."
	if typeof(value.target_id) != TYPE_STRING:
		return "Invalid behaviour target."
	if typeof(value.tick) != TYPE_INT or value.tick < 0:
		return "Invalid behaviour tick."
	return ""

## Explicitly unimplemented simulation hooks. They never claim learning or
## autonomy; callers must handle the error rather than treating it as success.
static func observe(_identity: Dictionary, _world: Dictionary) -> Dictionary:
	return {"error": "Life Core simulation is not implemented in this milestone."}

static func decide(_identity: Dictionary, _memory: Dictionary, _perception: Dictionary) -> Dictionary:
	return {"error": "Life Core simulation is not implemented in this milestone."}

static func learn(_identity: Dictionary, _experience: Dictionary) -> Dictionary:
	return {"error": "Life Core simulation is not implemented in this milestone."}
