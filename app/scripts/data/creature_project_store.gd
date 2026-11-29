extends RefCounted
## Versioned local snapshot store for M3 creature projects.
## Project data is JSON-only; generated Node3D/Mesh objects are rebuilt from
## procedural definitions. Legacy blueprint snapshots remain untouched.
const Spec = preload("res://scripts/forge/creature_spec.gd")
const LIMIT := 2097152
var directory: String


func _init(path: String = "user://creature_projects") -> void:
	directory = path


func _ensure() -> Error:
	return DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory))


func _read_json(path: String) -> Dictionary:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"error": "Could not open creature project."}
	if file.get_length() > LIMIT:
		file.close()
		return {"error": "Creature project exceeds the 2 MiB limit."}
	var text := file.get_as_text()
	file.close()
	var parser := JSON.new()
	if parser.parse(text) != OK:
		return {"error": "Creature project JSON is invalid."}
	if typeof(parser.data) != TYPE_DICTIONARY:
		return {"error": "Creature project must be a JSON object."}
	var project: Dictionary = parser.data
	var problem: String = Spec.validate_project(project)
	if not problem.is_empty():
		return {"error": problem}
	return {"error": "", "project": project}


func list_ids() -> PackedStringArray:
	var ids := PackedStringArray()
	if _ensure() != OK:
		return ids
	var dir := DirAccess.open(directory)
	if dir == null:
		return ids
	for entry in dir.get_directories():
		if entry.length() == 36:
			ids.append(entry)
	ids.sort()
	return ids


func load_latest(creature_id: String) -> Dictionary:
	if creature_id.length() != 36:
		return {"error": "Invalid creature project ID."}
	var path := directory.path_join(creature_id)
	var dir := DirAccess.open(path)
	if dir == null:
		return {"error": "Creature project folder unavailable."}

	var files := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("project_") and file.ends_with(".json") and file.length() == 33:
			var revision_text: String = file.substr(8, 20)
			if revision_text.is_valid_int() and int(revision_text) > 0:
				files.append(file)
	files.sort()
	if files.is_empty():
		return {"error": "No creature project snapshots available."}
	var revision: int = int(files[-1].substr(8, 20))
	var loaded: Dictionary = _read_json(path.path_join(files[-1]))
	if not loaded.error.is_empty():
		return {
			"error": "Latest creature project snapshot cannot be read: " + loaded.error,
			"revision": revision
		}
	if loaded.project.creature_id != creature_id:
		return {"error": "Creature project identity mismatch.", "revision": revision}
	loaded["revision"] = revision
	return loaded


func save(project: Dictionary, expected_revision: int) -> Dictionary:
	var problem: String = Spec.validate_project(project)
	if not problem.is_empty():
		return {"error": problem}
	if expected_revision < 0 or expected_revision >= 9223372036854775806:
		return {"error": "Invalid project revision."}
	if _ensure() != OK:
		return {"error": "Creature project storage is unavailable."}
	var path := directory.path_join(project.creature_id)
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path)) != OK:
		return {"error": "Creature project folder is unavailable."}
	var lock := ProjectSettings.globalize_path(path.path_join(".save-lock"))
	if DirAccess.make_dir_absolute(lock) != OK:
		return {"error": "Project save is locked; another instance may be writing."}
	var result: Dictionary = _save_locked(project, expected_revision, path)
	if DirAccess.remove_absolute(lock) != OK:
		result["warning"] = "Project snapshot was saved but its lock could not be removed."
	return result


func _save_locked(project: Dictionary, expected_revision: int, path: String) -> Dictionary:
	var revision_error := _revision_error(project.creature_id, expected_revision, path)
	if not revision_error.is_empty():
		return {"error": revision_error}
	var next_revision: int = expected_revision + 1
	var target := path.path_join("project_%020d.json" % next_revision)
	var temporary := path.path_join("pending_%020d_%08x.tmp" % [next_revision, randi()])
	var serialized := JSON.stringify(project, "  ")
	if serialized.to_utf8_buffer().size() > LIMIT:
		return {"error": "Creature project exceeds the 2 MiB limit."}
	var write_error := _write_temporary(temporary, serialized)
	if not write_error.is_empty():
		return {"error": write_error}
	var promote_error := _promote_temporary(temporary, target)
	if not promote_error.is_empty():
		return {"error": promote_error}
	return {"error": "", "revision": next_revision}


func _revision_error(creature_id: String, expected_revision: int, path: String) -> String:
	var dir := DirAccess.open(path)
	if dir == null:
		return "Creature project folder cannot be read."
	var found_snapshot := false
	for file in dir.get_files():
		if file.begins_with("project_") and file.ends_with(".json"):
			found_snapshot = true
	if not found_snapshot:
		return (
			""
			if expected_revision == 0
			else "Creature project snapshots are missing; save is disabled."
		)
	var current: Dictionary = load_latest(creature_id)
	if not current.error.is_empty():
		return current.error
	if int(current.revision) != expected_revision:
		return "Creature project changed in another instance; reload before saving."
	return ""


func _write_temporary(path: String, serialized: String) -> String:
	var output := FileAccess.open(path, FileAccess.WRITE)
	if output == null:
		return "Could not create temporary project file."
	output.store_string(serialized)
	output.flush()
	var write_error: Error = output.get_error()
	output.close()
	if write_error != OK:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
		return "Could not finish temporary project write."
	return ""


func _promote_temporary(temporary: String, target: String) -> String:
	if FileAccess.file_exists(target):
		return "Project target already exists; refusing to overwrite it."
	if (
		DirAccess.rename_absolute(
			ProjectSettings.globalize_path(temporary), ProjectSettings.globalize_path(target)
		)
		!= OK
	):
		return "Could not promote project snapshot; earlier snapshots are retained."
	return ""


func import_json(source_path: String) -> Dictionary:
	var loaded: Dictionary = _read_json(source_path)
	if not loaded.error.is_empty():
		return loaded
	var project: Dictionary = loaded.project
	var existing: Dictionary = load_latest(project.creature_id)
	if existing.error.is_empty():
		return {"error": "This UUID already exists; import refused to protect the saved project."}
	if (
		existing.error != "Creature project folder unavailable."
		and existing.error != "No creature project snapshots available."
	):
		return {"error": existing.error}
	var saved: Dictionary = save(project, 0)
	if not saved.error.is_empty():
		return saved
	return {"error": "", "project": project, "revision": saved.revision}


func _export_error(project: Dictionary, target_path: String, serialized: String) -> String:
	var problem: String = Spec.validate_project(project)
	if not problem.is_empty():
		return problem
	var error := ""
	if not target_path.to_lower().ends_with(".json"):
		error = "Choose a .json filename for the portable project."
	elif FileAccess.file_exists(target_path):
		error = "Export refuses to overwrite an existing file."
	elif not DirAccess.dir_exists_absolute(
		ProjectSettings.globalize_path(target_path.get_base_dir())
	):
		error = "Export folder is unavailable."
	elif serialized.to_utf8_buffer().size() > LIMIT:
		error = "Creature project exceeds the 2 MiB export limit."
	return error


func export_json(project: Dictionary, target_path: String) -> Dictionary:
	var serialized := JSON.stringify(project, "  ")
	var problem := _export_error(project, target_path, serialized)
	if not problem.is_empty():
		return {"error": problem}
	var temporary := target_path + ".pending-%08x" % randi()
	var write_error := _write_temporary(temporary, serialized)
	if not write_error.is_empty():
		return {"error": write_error}
	var promote_error := _promote_temporary(temporary, target_path)
	if not promote_error.is_empty():
		return {"error": promote_error}
	return {"error": "", "path": target_path}
