extends RefCounted
## Renderer-independent Life Core data contracts and deterministic calculations.
## These values describe simulated computational state; they are not claims of
## consciousness, subjective feeling, or biological equivalence.
const Blueprint = preload("res://scripts/forge/blueprint.gd")

const AUTONOMY_LEVELS := ["none", "supervised", "autonomous"]
const MEMORY_KINDS := ["experience", "preference", "relationship", "skill", "semantic", "procedural"]
const BEHAVIOUR_ACTIONS := ["idle", "explore", "rest", "seek_resources", "interact", "respond_environment"]
const NEED_KEYS := ["energy", "hunger", "rest", "curiosity", "comfort", "social"]
const SIMULATION_SCHEMA := 1
const MAX_MEMORY_ENTRIES := 512
const GOAL_STATUSES := ["active", "paused", "complete", "cancelled"]

static func identity(blueprint: Dictionary) -> Dictionary:
	if Blueprint.validate(blueprint) != "":
		return {"error": "Invalid creature blueprint."}
	return {
		"id": blueprint.id,
		"name": blueprint.name,
		"description": blueprint.description,
		"created_from": "blueprint",
		"schema": 1,
	}

static func stable_seed(identity_id: String) -> int:
	# FNV-1a over UTF-8 gives the same seed on every process/platform.
	var value: int = 2166136261
	for byte_value in identity_id.to_utf8_buffer():
		value = ((value ^ int(byte_value)) * 16777619) & 0xffffffff
	if value == 0:
		return 1
	return value

static func fresh_simulation(identity_id: String, _name: String = "Untitled", seed: int = -1) -> Dictionary:
	var resolved_seed := stable_seed(identity_id) if seed < 0 else seed
	if resolved_seed == 0:
		resolved_seed = 1
	return {
		"schema": SIMULATION_SCHEMA,
		"creature_id": identity_id,
		"tick": 0,
		"seed": resolved_seed,
		"rng_state": resolved_seed,
		"running": false,
		"speed": 1.0,
		"accumulator_us": 0,
		"initialized": false,
		"needs": {"energy": 0.75, "hunger": 0.2, "rest": 0.75, "curiosity": 0.5, "comfort": 0.75, "social": 0.5},
		"rules": default_need_rules(),
		"social_applicable": false,
		"position": {"x": 0.0, "y": 0.0},
		"environment_id": "",
		"resource_cooldowns": {},
		"active_goal_id": "",
		"current_goal": {"id": "need:idle", "text": "Observe the habitat", "priority": 0.0, "source": "system", "progress": 0.0},
		"current_behaviour": {"action": "idle", "target_id": "", "tick": 0},
	}

static func memory_entry(kind: String, text: String, tick: int, importance: float = 0.5, tags: Array = []) -> Dictionary:
	return {"kind": kind, "text": text, "tick": tick, "importance": importance, "tags": tags.duplicate()}

static func validate_memory(memory: Dictionary) -> String:
	if typeof(memory) != TYPE_DICTIONARY:
		return "Memory must be an object."
	if not memory.has_all(["identity_id", "entries", "autonomy"]):
		return "Missing memory fields."
	if not Blueprint.valid_id(memory.identity_id):
		return "Invalid identity reference."
	if memory.autonomy not in AUTONOMY_LEVELS:
		return "Invalid autonomy level."
	if typeof(memory.entries) != TYPE_ARRAY or memory.entries.size() > MAX_MEMORY_ENTRIES:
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
		if entry.has("importance") and not Blueprint.numeric(entry.importance, 0.0, 1.0):
			return "Memory importance must be 0-1."
		if entry.has("target_id") and (typeof(entry.target_id) != TYPE_STRING or entry.target_id.length() > 64):
			return "Memory target reference is invalid."
		if entry.has("tags"):
			if typeof(entry.tags) != TYPE_ARRAY or entry.tags.size() > 16:
				return "Memory tags are invalid."
			for tag in entry.tags:
				if typeof(tag) != TYPE_STRING or tag.length() > 48:
					return "Memory tag must be short text."
	return ""

static func retrieve_memories(memory: Dictionary, query: String, limit: int = 8) -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	if validate_memory(memory) != "" or limit <= 0:
		return result
	var words := query.to_lower().split(" ", false)
	var scored: Array[Dictionary] = []
	for index in range(memory.entries.size()):
		var entry: Dictionary = memory.entries[index]
		var searchable := str(entry.text).to_lower()
		for tag in entry.get("tags", []):
			searchable += " " + str(tag).to_lower()
		var score := float(entry.get("importance", 0.5)) * 0.25 + float(entry.tick) * 0.0001
		for word in words:
			if word.length() > 1 and searchable.contains(word):
				score += 1.0
		scored.append({"entry": entry, "score": score, "index": index})
	scored.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if is_equal_approx(float(a.score), float(b.score)):
			return int(a.index) > int(b.index)
		return float(a.score) > float(b.score)
	)
	for index in range(mini(limit, scored.size())):
		var entry: Dictionary = scored[index].entry
		result.append(entry.duplicate(true))
	return result

static func instincts() -> Dictionary:
	return {"curiosity": 0.5, "caution": 0.5, "sociability": 0.5, "energy": 0.5}

static func validate_instincts(value: Dictionary) -> String:
	for key in ["curiosity", "caution", "sociability", "energy"]:
		if not value.has(key) or not Blueprint.numeric(value[key], 0.0, 1.0):
			return "Instinct '%s' must be 0-1." % key
	return ""

static func infer_goal_kind(text: String) -> String:
	var lower := text.to_lower()
	if lower.contains("rest") or lower.contains("sleep") or lower.contains("recover"):
		return "rest"
	if lower.contains("food") or lower.contains("eat") or lower.contains("resource"):
		return "seek_resources"
	if lower.contains("social") or lower.contains("friend") or lower.contains("interact"):
		return "interact"
	if lower.contains("comfort") or lower.contains("shelter") or lower.contains("warm"):
		return "respond_environment"
	if lower.contains("explore") or lower.contains("discover") or lower.contains("curious"):
		return "explore"
	return "custom"

static func goal(id: String, text: String, priority: float) -> Dictionary:
	return {"id": id, "text": text, "priority": priority, "status": "active", "kind": infer_goal_kind(text), "progress": 0.0}

static func validate_goals(goals: Array) -> String:
	if goals.size() > 32:
		return "Too many goals."
	var seen: Dictionary = {}
	for g in goals:
		if typeof(g) != TYPE_DICTIONARY or not g.has_all(["id", "text", "priority", "status"]):
			return "Invalid goal."
		if typeof(g.id) != TYPE_STRING or g.id.strip_edges().is_empty() or g.id.length() > 64 or seen.has(g.id):
			return "Goal ID is invalid or duplicated."
		seen[g.id] = true
		if typeof(g.text) != TYPE_STRING or g.text.is_empty() or g.text.length() > 256:
			return "Goal text must be 1-256 characters."
		if not Blueprint.numeric(g.priority, 0.0, 1.0):
			return "Goal priority must be 0-1."
		if g.status not in GOAL_STATUSES:
			return "Invalid goal status."
		if g.has("kind") and g.kind not in BEHAVIOUR_ACTIONS + ["custom"]:
			return "Invalid goal kind."
		if g.has("progress") and not Blueprint.numeric(g.progress, 0.0, 1.0):
			return "Goal progress must be 0-1."
	return ""

static func default_need_rules() -> Dictionary:
	return {
		"energy": {"min": 0.0, "max": 1.0, "drift": -0.002, "actions": {"rest": 0.045, "explore": -0.018, "seek_resources": -0.006}},
		"hunger": {"min": 0.0, "max": 1.0, "drift": 0.004, "actions": {}},
		"rest": {"min": 0.0, "max": 1.0, "drift": -0.0015, "actions": {"rest": 0.05}},
		"curiosity": {"min": 0.0, "max": 1.0, "drift": 0.002, "actions": {"explore": -0.07}},
		"comfort": {"min": 0.0, "max": 1.0, "drift": 0.0, "actions": {}},
		"social": {"min": 0.0, "max": 1.0, "drift": 0.0, "actions": {}},
	}

static func validate_need_rules(rules: Dictionary) -> String:
	if typeof(rules) != TYPE_DICTIONARY or rules.size() != NEED_KEYS.size():
		return "Simulation need rules are incomplete."
	for key in NEED_KEYS:
		if not rules.has(key) or typeof(rules[key]) != TYPE_DICTIONARY:
			return "Missing need rule '%s'." % key
		var rule: Dictionary = rules[key]
		if rule.size() != 4 or not rule.has_all(["min", "max", "drift", "actions"]):
			return "Need rule '%s' is incomplete or has unsupported fields." % key
		if not Blueprint.numeric(rule.min, 0.0, 1.0) or not Blueprint.numeric(rule.max, 0.0, 1.0) or float(rule.min) >= float(rule.max):
			return "Need rule '%s' range must be increasing within 0-1." % key
		if not Blueprint.numeric(rule.drift, -0.1, 0.1) or typeof(rule.actions) != TYPE_DICTIONARY or rule.actions.size() > BEHAVIOUR_ACTIONS.size():
			return "Need rule '%s' update is invalid." % key
		for action in rule.actions:
			if action not in BEHAVIOUR_ACTIONS or not Blueprint.numeric(rule.actions[action], -1.0, 1.0):
				return "Need rule '%s' action update is invalid." % key
	return ""

static func normalized_need(needs: Dictionary, rules: Dictionary, key: String) -> float:
	var range: Dictionary = rules.get(key, {"min": 0.0, "max": 1.0})
	var width := float(range.max) - float(range.min)
	if width <= 0.0:
		return 0.0
	return clampf((float(needs.get(key, range.min)) - float(range.min)) / width, 0.0, 1.0)

static func validate_simulation(value: Dictionary, identity_id: String = "") -> String:
	if typeof(value) != TYPE_DICTIONARY:
		return "Simulation state must be an object."
	var required := ["schema", "creature_id", "tick", "seed", "rng_state", "running", "speed", "accumulator_us", "initialized", "needs", "rules", "social_applicable", "position", "environment_id", "resource_cooldowns", "active_goal_id", "current_goal", "current_behaviour"]
	if not value.has_all(required):
		return "Simulation state is incomplete."
	if int(value.schema) != SIMULATION_SCHEMA:
		return "Unsupported simulation state schema."
	if not Blueprint.valid_id(value.creature_id) or (not identity_id.is_empty() and value.creature_id != identity_id):
		return "Simulation identity mismatch."
	if typeof(value.tick) != TYPE_INT or value.tick < 0 or typeof(value.seed) != TYPE_INT or value.seed <= 0 or typeof(value.rng_state) != TYPE_INT:
		return "Simulation tick, random seed, or random state is invalid."
	if typeof(value.running) != TYPE_BOOL or typeof(value.initialized) != TYPE_BOOL or typeof(value.social_applicable) != TYPE_BOOL:
		return "Simulation flags are invalid."
	if not [0.25, 0.5, 1.0, 2.0, 4.0].has(float(value.speed)):
		return "Simulation speed is unsupported."
	if typeof(value.accumulator_us) != TYPE_INT or value.accumulator_us < 0 or value.accumulator_us > 31536000000000:
		return "Simulation clock accumulator is invalid."
	if typeof(value.needs) != TYPE_DICTIONARY or typeof(value.rules) != TYPE_DICTIONARY:
		return "Simulation needs or rules are invalid."
	var rules_problem := validate_need_rules(value.rules)
	if not rules_problem.is_empty():
		return rules_problem
	for key in NEED_KEYS:
		var rule: Dictionary = value.rules[key]
		if not value.needs.has(key) or not Blueprint.numeric(value.needs[key], float(rule.min), float(rule.max)):
			return "Need '%s' is outside its configured range." % key
	if typeof(value.position) != TYPE_DICTIONARY or not value.position.has_all(["x", "y"]):
		return "Simulation position is invalid."
	if not Blueprint.numeric(value.position.x, -5000.0, 5000.0) or not Blueprint.numeric(value.position.y, -5000.0, 5000.0):
		return "Simulation position is out of bounds."
	if typeof(value.environment_id) != TYPE_STRING or value.environment_id.length() > 64 or typeof(value.resource_cooldowns) != TYPE_DICTIONARY or value.resource_cooldowns.size() > 256:
		return "Simulation environment state is invalid."
	for object_id in value.resource_cooldowns:
		if typeof(object_id) != TYPE_STRING or object_id.length() > 64 or typeof(value.resource_cooldowns[object_id]) != TYPE_INT or value.resource_cooldowns[object_id] < 0:
			return "Resource cooldown data is invalid."
	if typeof(value.active_goal_id) != TYPE_STRING or value.active_goal_id.length() > 64 or typeof(value.current_goal) != TYPE_DICTIONARY:
		return "Current goal is invalid."
	if not value.current_goal.has_all(["id", "text", "priority", "source", "progress"]):
		return "Current goal is incomplete."
	if typeof(value.current_goal.id) != TYPE_STRING or typeof(value.current_goal.text) != TYPE_STRING or typeof(value.current_goal.source) != TYPE_STRING:
		return "Current goal text is invalid."
	if not Blueprint.numeric(value.current_goal.priority, 0.0, 1.0) or not Blueprint.numeric(value.current_goal.progress, 0.0, 1.0):
		return "Current goal priority or progress is invalid."
	if typeof(value.current_behaviour) != TYPE_DICTIONARY or validate_behaviour(value.current_behaviour) != "":
		return "Current behaviour is invalid."
	return ""

static func need_scores(needs: Dictionary, instincts: Dictionary, social_applicable: bool = true, rules: Dictionary = {}) -> Dictionary:
	var configured := default_need_rules() if rules.is_empty() else rules
	var energy := normalized_need(needs, configured, "energy")
	var hunger := normalized_need(needs, configured, "hunger")
	var rest := normalized_need(needs, configured, "rest")
	var curiosity := normalized_need(needs, configured, "curiosity")
	var comfort := normalized_need(needs, configured, "comfort")
	var social := normalized_need(needs, configured, "social")
	return {
		"energy": clampf((1.0 - energy) * (0.8 + float(instincts.get("energy", 0.5))), 0.0, 1.0),
		"hunger": hunger,
		"rest": 1.0 - rest,
		"curiosity": clampf(curiosity * (0.5 + float(instincts.get("curiosity", 0.5))), 0.0, 1.0),
		"comfort": 1.0 - comfort,
		"social": 1.0 - social if social_applicable else 0.0,
	}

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

static func behaviour(action: String, target_id: String = "", tick: int = 0) -> Dictionary:
	return {"action": action, "target_id": target_id, "tick": tick}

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

static func append_memory(memory: Dictionary, entry: Dictionary) -> String:
	var problem := validate_memory(memory)
	if not problem.is_empty():
		return problem
	var candidate := memory.duplicate(true)
	candidate.entries.append(entry.duplicate(true))
	while candidate.entries.size() > MAX_MEMORY_ENTRIES:
		candidate.entries.pop_front()
	problem = validate_memory(candidate)
	if not problem.is_empty():
		return problem
	memory.entries = candidate.entries
	return ""

static func migrate_profile(profile: Dictionary) -> Dictionary:
	var result := profile.duplicate(true)
	result.schema = 3
	if not result.has("identity"):
		result.identity = {"id": result.get("creature_id", ""), "name": "Untitled", "description": "", "attributes": {}}
	if not result.has("simulation"):
		result.simulation = fresh_simulation(str(result.get("creature_id", "")), str(result.identity.get("name", "Untitled")))
	for index in range(result.get("goals", []).size()):
		var existing: Dictionary = result.goals[index]
		if not existing.has("kind"):
			existing.kind = infer_goal_kind(str(existing.get("text", "")))
		if not existing.has("progress"):
			existing.progress = 0.0
	if not result.has("development"):
		result.development = {"health": 1.0, "thirst": 0.2, "mood": 0.6, "trust": 0.0, "bonding": 0.0, "experience": 0, "growth": 0.0, "last_fed_unix": 0, "last_interaction_unix": 0}
	if not result.has("knowledge"):
		result.knowledge = []
	if not result.has("skills"):
		result.skills = []
	if not result.has("agent_tasks"):
		result.agent_tasks = []
	var legacy_entries: Array = result.memory.get("entries", [])
	for index in range(legacy_entries.size()):
		var memory_entry: Variant = legacy_entries[index]
		if typeof(memory_entry) == TYPE_DICTIONARY and not memory_entry.has("id"):
			# Stable across re-reading the same legacy snapshot; index separates
			# identical entries. Preserve all existing IDs unchanged.
			var seed := "bean.life.memory.v1|" + str(result.get("creature_id", "")) + "|" + str(index) + "|" + JSON.stringify(memory_entry)
			var hex := seed.sha256_text()
			memory_entry.id = "%s-%s-5%s-8%s-%s" % [hex.substr(0, 8), hex.substr(8, 4), hex.substr(13, 3), hex.substr(17, 3), hex.substr(20, 12)]
			memory_entry.provenance = "legacy_life_memory"
	return result

## Honest M2 compatibility hooks retained; simulation execution lives in the
## separate SimulationEngine so presentation never owns simulation rules.
static func observe(_identity: Dictionary, _world: Dictionary) -> Dictionary:
	return {"error": "Use SimulationEngine.observe_state for validated world observations."}

static func decide(_identity: Dictionary, _memory: Dictionary, _perception: Dictionary) -> Dictionary:
	return {"error": "Use SimulationEngine.select_decision for deterministic decisions."}

static func learn(_identity: Dictionary, _experience: Dictionary) -> Dictionary:
	return {"error": "Adaptive learning is not part of deterministic M4 simulation."}
