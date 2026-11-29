extends RefCounted
## Life profile snapshots: instincts, goals, memory and autonomy per creature.
## Same revision/lock discipline as blueprint snapshots. NOT a simulator.
const LifeCore = preload("res://scripts/life/life_core.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const LIMIT := 262144
var directory: String

func _init(path: String = "user://life_profiles") -> void:
	directory = path

func fresh_profile(creature_id: String) -> Dictionary:
	return {
		"schema": 1,
		"creature_id": creature_id,
		"instincts": LifeCore.instincts(),
		"goals": [],
		"memory": {"identity_id": creature_id, "entries": [], "autonomy": "supervised"},
	}

func validate(value: Dictionary) -> String:
	if typeof(value) != TYPE_DICTIONARY:
		return "Life profile must be an object."
	if not value.has_all(["schema", "creature_id", "instincts", "goals", "memory"]):
		return "Missing life profile fields."
	for key in value:
		if key not in ["schema", "creature_id", "instincts", "goals", "memory"]:
			return "Unsupported life profile field."
	if not Blueprint.numeric(value.schema, 1, 1):
		return "Unsupported life schema."
	if not Blueprint.valid_id(value.creature_id):
		return "Invalid creature reference."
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
	return ""

func read_json(path: String) -> Dictionary:
	var input := FileAccess.open(path, FileAccess.READ)
	if input == null: return {"error": "Could not open file."}
	if input.get_length() > LIMIT: return {"error": "File exceeds 256 KiB."}
	var text := input.get_as_text()
	input.close()
	var parser := JSON.new()
	if parser.parse(text) != OK: return {"error": "Invalid JSON."}
	var value = parser.data
	var problem: String = validate(value)
	if not problem.is_empty(): return {"error": problem}
	value.schema = int(value.schema)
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
