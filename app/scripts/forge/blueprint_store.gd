extends RefCounted
## Provisional local blueprint snapshots, NOT the planned authoritative SQLite store.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const LIMIT := 262144
var directory: String

func _init(path: String = "user://creature_drafts") -> void:
	directory = path

func read_json(path: String) -> Dictionary:
	var input := FileAccess.open(path, FileAccess.READ)
	if input == null: return {"error": "Could not open file."}
	if input.get_length() > LIMIT: return {"error": "File exceeds 256 KiB."}
	var text := input.get_as_text()
	input.close()
	var parser := JSON.new()
	if parser.parse(text) != OK: return {"error": "Invalid JSON."}
	var value = parser.data
	var problem: String = Blueprint.validate(value)
	if not problem.is_empty(): return {"error": problem}
	value.schema = int(value.schema)
	# Migrate legacy v1 snapshots in memory (UUIDs preserved); the next save
	# writes the current schema. Files on disk are never rewritten here.
	value = Blueprint.migrate(value)
	return {"blueprint": value, "error": ""}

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
	if not Blueprint.valid_id(id): return {"error": "Invalid entity ID."}
	var path := directory.path_join(id)
	var dir := DirAccess.open(path)
	if dir == null: return {"error": "Creature folder unavailable."}
	var files := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("snapshot_") and file.ends_with(".json") and file.length() == 34:
			var seq := file.substr(9, 20)
			if seq.is_valid_int() and int(seq) > 0: files.append(file)
	files.sort()
	if files.is_empty(): return {"error": "No snapshots available."}
	var revision := int(files[-1].substr(9, 20))
	# Never silently fall back through an unknown or damaged schema; preserve all files.
	var loaded := read_json(path.path_join(files[-1]))
	if not loaded.error.is_empty(): return {"error": "Latest snapshot cannot be read: " + loaded.error, "revision": revision}
	if loaded.blueprint.id != id: return {"error": "Snapshot identity mismatch.", "revision": revision}
	loaded["revision"] = revision
	return loaded

func save(value: Dictionary, expected_revision: int) -> Dictionary:
	var problem: String = Blueprint.validate(value)
	if not problem.is_empty(): return {"error": problem}
	if expected_revision < 0 or expected_revision >= 9223372036854775806: return {"error": "Invalid revision."}
	var path := directory.path_join(value.id)
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path)) != OK: return {"error": "Creature folder unavailable."}
	var lock := ProjectSettings.globalize_path(path.path_join(".save-lock"))
	if DirAccess.make_dir_absolute(lock) != OK: return {"error": "Save is locked; wait for another instance or see recovery instructions."}
	var result := _save_locked(value, expected_revision, path)
	if DirAccess.remove_absolute(lock) != OK:
		result["warning"] = "Save lock could not be removed; see recovery instructions."
	return result

func _save_locked(value: Dictionary, expected_revision: int, path: String) -> Dictionary:
	var dir := DirAccess.open(path)
	if dir == null: return {"error": "Creature folder cannot be read."}
	var files := dir.get_files()
	var any_snapshot := false
	for file in files:
		if file.begins_with("snapshot_") and file.ends_with(".json"):
			any_snapshot = true
	if any_snapshot:
		var loaded := load_latest(value.id)
		if not loaded.error.is_empty(): return {"error": loaded.error}
		if loaded.revision != expected_revision: return {"error": "Creature changed in another instance; reload before saving."}
	elif expected_revision != 0:
		return {"error": "Creature snapshots are missing; saving is disabled."}
	var next := expected_revision + 1
	var target := path.path_join("snapshot_%020d.json" % next)
	if FileAccess.file_exists(target): return {"error": "Snapshot already exists."}
	var temporary := path.path_join("pending_%020d_%08x.tmp" % [next, randi()])
	if FileAccess.file_exists(temporary): return {"error": "Temporary file already exists."}
	var data := JSON.stringify(value, "  ")
	if data.to_utf8_buffer().size() > LIMIT: return {"error": "Blueprint exceeds 256 KiB."}
	var output := FileAccess.open(temporary, FileAccess.WRITE)
	if output == null: return {"error": "Could not write temporary snapshot."}
	output.store_string(data)
	output.flush()
	var error := output.get_error()
	output.close()
	if error != OK: return {"error": "Could not finish snapshot write."}
	if DirAccess.rename_absolute(ProjectSettings.globalize_path(temporary), ProjectSettings.globalize_path(target)) != OK: return {"error": "Could not promote snapshot; previous snapshots retained."}
	return {"error": "", "revision": next}

func export_new(value: Dictionary, parent: String) -> Dictionary:
	var problem: String = Blueprint.validate(value)
	if not problem.is_empty(): return {"error": problem}
	if not DirAccess.dir_exists_absolute(parent): return {"error": "Export folder is unavailable."}
	var data := JSON.stringify(value, "  ")
	if data.to_utf8_buffer().size() > LIMIT: return {"error": "Blueprint exceeds 256 KiB."}
	# Reserve a new directory atomically. Never open a pre-existing export file.
	var folder := parent.path_join("BEAN-LYF-" + value.id + "-%08x" % randi())
	if DirAccess.make_dir_absolute(folder) != OK: return {"error": "Could not create a new export folder."}
	var path := folder.path_join("blueprint.json")
	var output := FileAccess.open(path, FileAccess.WRITE)
	if output == null: return {"error": "Could not create export file; empty folder was retained."}
	output.store_string(data)
	output.flush()
	var err := output.get_error()
	output.close()
	if err != OK: return {"error": "Export write failed; partial export was retained for inspection."}
	return {"error": "", "path": path}
