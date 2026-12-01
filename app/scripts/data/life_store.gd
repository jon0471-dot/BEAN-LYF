extends RefCounted
## Life profile snapshots: instincts, goals, memory and autonomy per creature.
## Same revision/lock discipline as blueprint snapshots. NOT a simulator.
const LifeCore = preload("res://scripts/life/life_core.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const CreatureSystems = preload("res://scripts/life/creature_life_systems.gd")
const LIMIT := 262144
const CURRENT_SCHEMA := 3
var directory: String

func _init(path: String = "user://life_profiles") -> void:
	directory = path

func fresh_profile(creature_id: String, creature_name: String = "Untitled", description: String = "") -> Dictionary:
	return {
		"schema": CURRENT_SCHEMA,
		"creature_id": creature_id,
		"identity": {"id": creature_id, "name": creature_name, "description": description, "attributes": {}},
		"instincts": LifeCore.instincts(),
		"goals": [],
		"memory": {"identity_id": creature_id, "entries": [], "autonomy": "supervised"},
		"simulation": LifeCore.fresh_simulation(creature_id, creature_name),
		"development": {"health": 1.0, "thirst": 0.2, "mood": 0.6, "trust": 0.0, "bonding": 0.0, "experience": 0, "growth": 0.0, "last_fed_unix": 0, "last_interaction_unix": 0},
		"knowledge": [], "skills": [], "agent_tasks": [],
	}

func validate(value: Dictionary) -> String:
	if typeof(value) == TYPE_DICTIONARY:
		_normalize_profile_integer_fields(value)
	if typeof(value) != TYPE_DICTIONARY:
		return "Life profile must be an object."
	if not value.has_all(["schema", "creature_id", "instincts", "goals", "memory"]):
		return "Missing life profile fields."
	if not Blueprint.numeric(value.schema, 1, CURRENT_SCHEMA):
		return "Unsupported life schema."
	var schema := int(value.schema)
	var allowed := ["schema", "creature_id", "instincts", "goals", "memory"]
	if schema >= 2:
		allowed.append_array(["identity", "simulation"])
	if schema >= 3:
		allowed.append_array(["development", "knowledge", "skills", "agent_tasks"])
	for key in value:
		if key not in allowed:
			return "Unsupported life profile field."
	if not Blueprint.valid_id(value.creature_id):
		return "Invalid creature reference."
	if typeof(value.instincts) != TYPE_DICTIONARY or typeof(value.goals) != TYPE_ARRAY or typeof(value.memory) != TYPE_DICTIONARY:
		return "Life profile instincts, goals, or memory have invalid types."
	var instinct_problem: String = LifeCore.validate_instincts(value.instincts)
	if not instinct_problem.is_empty():
		return instinct_problem
	var goal_problem: String = LifeCore.validate_goals(value.goals)
	if not goal_problem.is_empty():
		return goal_problem
	var memory_problem: String = LifeCore.validate_memory(value.memory)
	if not memory_problem.is_empty():
		return memory_problem
	if value.memory.identity_id != value.creature_id:
		return "Memory identity does not match profile creature."
	if schema >= 2:
		if not value.has_all(["identity", "simulation"]) or typeof(value.identity) != TYPE_DICTIONARY:
			return "Life profile identity or simulation state is missing."
		if not value.identity.has_all(["id", "name", "description", "attributes"]):
			return "Life profile identity is incomplete."
		if typeof(value.simulation) != TYPE_DICTIONARY:
			return "Life profile simulation state is invalid."
		if value.identity.id != value.creature_id or typeof(value.identity.name) != TYPE_STRING or value.identity.name.strip_edges().is_empty() or value.identity.name.length() > 100:
			return "Life profile identity is invalid."
		if typeof(value.identity.description) != TYPE_STRING or value.identity.description.length() > 4000 or typeof(value.identity.attributes) != TYPE_DICTIONARY or value.identity.attributes.size() > 32:
			return "Life profile identity attributes are invalid."
		for attribute in value.identity.attributes:
			var attribute_value = value.identity.attributes[attribute]
			if typeof(attribute) != TYPE_STRING or attribute.is_empty() or attribute.length() > 64:
				return "Life profile identity attribute name is invalid."
			if typeof(attribute_value) == TYPE_STRING and attribute_value.length() <= 256:
				continue
			if typeof(attribute_value) in [TYPE_BOOL] or Blueprint.numeric(attribute_value, -1000000.0, 1000000.0):
				continue
			return "Life profile identity attributes must be bounded text, number, or boolean values."
		var simulation_problem: String = LifeCore.validate_simulation(value.simulation, value.creature_id)
		if not simulation_problem.is_empty():
			return simulation_problem
	if schema >= 3:
		var development_problem: String = CreatureSystems.validate_profile_data(value)
		if not development_problem.is_empty():
			return development_problem
	return ""

func _normalize_integer_field(target: Dictionary, key: String) -> void:
	var raw: Variant = target.get(key)
	if typeof(raw) != TYPE_FLOAT:
		return
	var number := float(raw)
	if is_finite(number) and floorf(number) == number:
		target[key] = int(number)

func _normalize_profile_integer_fields(value: Dictionary) -> void:
	_normalize_integer_field(value, "schema")
	var memory: Variant = value.get("memory")
	if typeof(memory) == TYPE_DICTIONARY and typeof(memory.get("entries")) == TYPE_ARRAY:
		for entry in memory.entries:
			if typeof(entry) == TYPE_DICTIONARY:
				_normalize_integer_field(entry, "tick")
				_normalize_integer_field(entry, "created_unix")
	var development: Variant = value.get("development")
	if typeof(development) == TYPE_DICTIONARY:
		for key in ["experience", "last_fed_unix", "last_interaction_unix"]:
			_normalize_integer_field(development, key)
	var knowledge: Variant = value.get("knowledge")
	if typeof(knowledge) == TYPE_ARRAY:
		for item in knowledge:
			if typeof(item) == TYPE_DICTIONARY:
				_normalize_integer_field(item, "introduced_unix")
	var skills: Variant = value.get("skills")
	if typeof(skills) == TYPE_ARRAY:
		for skill in skills:
			if typeof(skill) != TYPE_DICTIONARY:
				continue
			for key in ["successes", "errors", "last_practiced_unix"]:
				_normalize_integer_field(skill, key)
			for entry in skill.get("practice_history", []):
				if typeof(entry) == TYPE_DICTIONARY:
					_normalize_integer_field(entry, "at_unix")
			for entry in skill.get("feedback", []):
				if typeof(entry) == TYPE_DICTIONARY:
					_normalize_integer_field(entry, "at_unix")
	var tasks: Variant = value.get("agent_tasks")
	if typeof(tasks) == TYPE_ARRAY:
		for task in tasks:
			if typeof(task) == TYPE_DICTIONARY:
				_normalize_integer_field(task, "created_unix")
	var simulation: Variant = value.get("simulation")
	if typeof(simulation) != TYPE_DICTIONARY:
		return
	for key in ["schema", "tick", "seed", "rng_state", "accumulator_us"]:
		_normalize_integer_field(simulation, key)
	var cooldowns: Variant = simulation.get("resource_cooldowns")
	if typeof(cooldowns) == TYPE_DICTIONARY:
		for key in cooldowns.keys():
			var cooldown: Variant = cooldowns[key]
			if typeof(cooldown) == TYPE_FLOAT and is_finite(float(cooldown)) and floorf(float(cooldown)) == float(cooldown):
				cooldowns[key] = int(cooldown)
	var behaviour: Variant = simulation.get("current_behaviour")
	if typeof(behaviour) == TYPE_DICTIONARY:
		_normalize_integer_field(behaviour, "tick")

func read_json(path: String) -> Dictionary:
	var input := FileAccess.open(path, FileAccess.READ)
	if input == null: return {"error": "Could not open file."}
	if input.get_length() > LIMIT: return {"error": "File exceeds 256 KiB."}
	var text := input.get_as_text()
	input.close()
	var parser := JSON.new()
	if parser.parse(text) != OK: return {"error": "Invalid JSON."}
	if typeof(parser.data) != TYPE_DICTIONARY:
		return {"error": "Life profile JSON must contain an object."}
	var value: Dictionary = parser.data
	_normalize_profile_integer_fields(value)
	var problem: String = validate(value)
	if not problem.is_empty(): return {"error": problem}
	value.schema = int(value.schema)
	if int(value.schema) < CURRENT_SCHEMA:
		value = LifeCore.migrate_profile(value)
		problem = validate(value)
		if not problem.is_empty(): return {"error": "Migrated life profile is invalid: " + problem}
	return {"profile": value, "error": ""}

func list_ids() -> PackedStringArray:
	var ids := PackedStringArray()
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) != OK: return ids
	var dir := DirAccess.open(directory)
	if dir == null: return ids
	for entry in dir.get_directories():
		if Blueprint.valid_id(entry): ids.append(entry)
	ids.sort()
	return ids

func load_latest(id: String) -> Dictionary:
	if not Blueprint.valid_id(id): return {"error": "Invalid creature ID."}
	var path := directory.path_join(id)
	var dir := DirAccess.open(path)
	if dir == null: return {"error": "Life profile folder unavailable."}
	var files := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("snapshot_") and file.ends_with(".json") and file.length() == 34:
			var seq := file.substr(9, 20)
			if seq.is_valid_int() and int(seq) > 0: files.append(file)
	files.sort()
	if files.is_empty(): return {"error": "No life snapshots available."}
	var revision := int(files[-1].substr(9, 20))
	var loaded := read_json(path.path_join(files[-1]))
	if not loaded.error.is_empty(): return {"error": "Latest snapshot cannot be read: " + loaded.error, "revision": revision}
	if loaded.profile.creature_id != id: return {"error": "Snapshot identity mismatch.", "revision": revision}
	loaded["revision"] = revision
	return loaded

func save(value: Dictionary, expected_revision: int) -> Dictionary:
	if typeof(value) == TYPE_DICTIONARY and value.has("schema") and int(value.schema) < CURRENT_SCHEMA:
		value = LifeCore.migrate_profile(value)
	var problem: String = validate(value)
	if not problem.is_empty(): return {"error": problem}
	if expected_revision < 0 or expected_revision >= 9223372036854775806: return {"error": "Invalid revision."}
	var path := directory.path_join(value.creature_id)
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path)) != OK: return {"error": "Life folder unavailable."}
	var lock := ProjectSettings.globalize_path(path.path_join(".save-lock"))
	if DirAccess.make_dir_absolute(lock) != OK: return {"error": "Save is locked; wait for another instance."}
	var result := _save_locked(value, expected_revision, path)
	if DirAccess.remove_absolute(lock) != OK:
		result["warning"] = "Save lock could not be removed."
	return result

func _save_locked(value: Dictionary, expected_revision: int, path: String) -> Dictionary:
	var dir := DirAccess.open(path)
	if dir == null: return {"error": "Life folder cannot be read."}
	var any_snapshot := false
	for file in dir.get_files():
		if file.begins_with("snapshot_") and file.ends_with(".json"):
			any_snapshot = true
	if any_snapshot:
		var loaded := load_latest(value.creature_id)
		if not loaded.error.is_empty(): return {"error": loaded.error}
		if loaded.revision != expected_revision: return {"error": "Life profile changed in another instance; reload before saving."}
	elif expected_revision != 0:
		return {"error": "Life snapshots are missing; saving is disabled."}
	var next := expected_revision + 1
	var target := path.path_join("snapshot_%020d.json" % next)
	if FileAccess.file_exists(target): return {"error": "Snapshot already exists."}
	var temporary := path.path_join("pending_%020d_%08x.tmp" % [next, randi()])
	var data := JSON.stringify(value, "  ")
	if data.to_utf8_buffer().size() > LIMIT: return {"error": "Life profile exceeds 256 KiB."}
	var output := FileAccess.open(temporary, FileAccess.WRITE)
	if output == null: return {"error": "Could not write temporary snapshot."}
	output.store_string(data)
	output.flush()
	var error := output.get_error()
	output.close()
	if error != OK: return {"error": "Could not finish snapshot write."}
	if DirAccess.rename_absolute(ProjectSettings.globalize_path(temporary), ProjectSettings.globalize_path(target)) != OK: return {"error": "Could not promote snapshot; previous snapshots retained."}
	return {"error": "", "revision": next}
