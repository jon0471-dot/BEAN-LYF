extends RefCounted
## Owner-local, revisioned scratch drafts. Permanent creature records remain in
## CreatureTypedCatalog; drafts never enter the collection until explicit approval.
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const MAX_SNAPSHOT_BYTES := 1048576
const MAX_REVISIONS := 24
var directory: String


func _init(path: String = "user://imagination_drafts") -> void:
	directory = path


func _ensure() -> bool:
	return DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) == OK


func _valid_draft_id(draft_id: String) -> bool:
	return Blueprint.valid_id(draft_id)


func _draft_dir(draft_id: String) -> String:
	return directory.path_join(draft_id)


func _deletion_pending(draft_id: String) -> bool:
	if FileAccess.file_exists(directory.path_join("delete_" + draft_id + ".json")):
		return true
	var dir := DirAccess.open(directory)
	if dir == null:
		return false
	for name in dir.get_files():
		if name.begins_with(".delete_" + draft_id + ".json.pending-"):
			return true
	for name in dir.get_directories():
		if name == "delete_" + draft_id + ".json" or name.begins_with(".delete_" + draft_id + ".json.pending-"):
			return true
	return DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(directory.path_join(".delete_" + draft_id + ".quarantine")))


func _normalize_blueprint_numbers(value: Dictionary) -> void:
	for key in ["schema", "appearance_schema", "appearance_version"]:
		_normalize_int(value, key)
	var growth: Variant = value.get("growth", {})
	if typeof(growth) == TYPE_DICTIONARY:
		_normalize_int(growth, "experience_to_grow")
	var body: Variant = value.get("body", {})
	if typeof(body) == TYPE_DICTIONARY:
		_normalize_int(body, "eyes")
		var anatomy: Variant = body.get("anatomy", {})
		if typeof(anatomy) == TYPE_DICTIONARY:
			for key in ["fins", "wings", "limbs", "tails", "horns", "ears", "spikes", "segments", "heads"]:
				_normalize_int(anatomy, key)
			for appendage in anatomy.get("appendages", []):
				if typeof(appendage) == TYPE_DICTIONARY:
					_normalize_int(appendage, "count")


func _normalize_int(target: Dictionary, key: String) -> void:
	var value: Variant = target.get(key)
	if typeof(value) == TYPE_FLOAT and is_finite(float(value)) and floorf(float(value)) == float(value):
		target[key] = int(value)


func _read_snapshot(path: String) -> Dictionary:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"error": "Draft snapshot cannot be opened."}
	if file.get_length() > MAX_SNAPSHOT_BYTES:
		file.close()
		return {"error": "Draft snapshot exceeds 1 MiB."}
	var parsed: Variant = JSON.parse_string(file.get_as_text())
	file.close()
	if typeof(parsed) != TYPE_DICTIONARY or not parsed.has_all(["schema", "draft_id", "revision", "prompt", "blueprint", "history"]):
		return {"error": "Draft snapshot is malformed and was not changed."}
	if int(parsed.schema) != 1 or not _valid_draft_id(str(parsed.draft_id)):
		return {"error": "Draft schema or identity is unsupported."}
	var blueprint: Dictionary = TypedBlueprint.migrate(parsed.blueprint)
	_normalize_blueprint_numbers(blueprint)
	var problem := TypedBlueprint.validate(blueprint)
	if not problem.is_empty():
		return {"error": "Draft blueprint failed validation: " + problem}
	if typeof(parsed.prompt) != TYPE_STRING or str(parsed.prompt).length() > 4000:
		return {"error": "Draft prompt is invalid."}
	var base_value: Variant = parsed.get("base_creature_revision", -1)
	if typeof(base_value) not in [TYPE_INT, TYPE_FLOAT] or not is_finite(float(base_value)) or floorf(float(base_value)) != float(base_value) or int(base_value) < -1:
		return {"error": "Draft base creature revision is invalid."}
	parsed["base_creature_revision"] = int(base_value)
	if typeof(parsed.history) != TYPE_ARRAY or parsed.history.size() > MAX_REVISIONS:
		return {"error": "Draft history is invalid or exceeds its bound."}
	parsed.blueprint = blueprint
	for historical in parsed.history:
		if typeof(historical) != TYPE_DICTIONARY or not historical.has_all(["revision", "blueprint", "at_unix"]):
			return {"error": "A saved draft revision is malformed."}
		var old: Dictionary = TypedBlueprint.migrate(historical.blueprint)
		_normalize_blueprint_numbers(old)
		problem = TypedBlueprint.validate(old)
		if not problem.is_empty():
			return {"error": "A saved draft revision failed validation: " + problem}
			historical.blueprint = old
	return {"error": "", "snapshot": parsed}


func list_drafts() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	if not _ensure():
		return result
	var dir := DirAccess.open(directory)
	if dir == null:
		return result
	var ids := dir.get_directories()
	ids.sort()
	for draft_id in ids:
		var loaded := load_latest(str(draft_id))
		if loaded.get("error", "").is_empty():
			result.append({
				"draft_id": str(draft_id),
				"name": str(loaded.snapshot.blueprint.name),
				"revision": int(loaded.snapshot.revision),
				"updated_at_unix": int(loaded.snapshot.updated_at_unix),
				"approved_creature_id": str(loaded.snapshot.get("approved_creature_id", "")),
			})
	return result


func load_latest(draft_id: String) -> Dictionary:
	if not _valid_draft_id(draft_id):
		return {"error": "Draft ID is invalid."}
	if _deletion_pending(draft_id):
		return {"error": "Draft deletion pending; preserve tombstone and revision evidence."}
	var path := _draft_dir(draft_id)
	var dir := DirAccess.open(path)
	if dir == null:
		return {"error": "Draft not found."}
	var snapshots := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("draft_") and file.ends_with(".json"):
			snapshots.append(file)
	snapshots.sort()
	if snapshots.is_empty():
		return {"error": "Draft has no saved revisions."}
	var loaded := _read_snapshot(path.path_join(snapshots[-1]))
	if not loaded.error.is_empty():
		return loaded
	loaded["revision"] = int(loaded.snapshot.revision)
	return loaded


func save_draft(draft_id: String, blueprint: Dictionary, prompt: String, expected_revision: int, approved_creature_id: String = "", base_creature_revision: int = -1) -> Dictionary:
	if not _valid_draft_id(draft_id):
		return {"error": "Draft ID is invalid."}
	if prompt.length() > 4000 or expected_revision < 0 or expected_revision >= 9223372036854775806 or base_creature_revision < -1:
		return {"error": "Draft prompt or revision is outside its safe range."}
	var candidate := TypedBlueprint.migrate(blueprint)
	_normalize_blueprint_numbers(candidate)
	var problem := TypedBlueprint.validate(candidate)
	if not problem.is_empty():
		return {"error": "Draft not saved: " + problem}
	if not approved_creature_id.is_empty() and not Blueprint.valid_id(approved_creature_id):
		return {"error": "Linked approved creature ID is invalid."}
	if not _ensure():
		return {"error": "Draft storage is unavailable."}
	if _deletion_pending(draft_id):
		return {"error": "Draft deletion pending; refusing to save."}
	var current := load_latest(draft_id)
	var next_revision := 1
	var history: Array = []
	if current.error.is_empty():
		if int(current.snapshot.revision) != expected_revision:
			return {"error": "Draft changed elsewhere; reload before saving."}
		next_revision = expected_revision + 1
		var recorded_base := int(current.snapshot.get("base_creature_revision", -1))
		if recorded_base >= 0 and base_creature_revision >= 0 and base_creature_revision != recorded_base:
			return {"error": "Draft base creature revision is immutable; create a new draft to resolve a conflict."}
		if recorded_base >= 0:
			base_creature_revision = recorded_base
		history = current.snapshot.history.duplicate(true)
		history.append({
			"revision": int(current.snapshot.revision),
			"at_unix": int(current.snapshot.updated_at_unix),
			"blueprint": current.snapshot.blueprint.duplicate(true),
			"prompt": str(current.snapshot.prompt),
		})
	elif expected_revision != 0 or str(current.error) not in ["Draft not found.", "Draft has no saved revisions."]:
		# A malformed authoritative revision is damaged evidence, not absence.
		return {"error": current.error}
	while history.size() > MAX_REVISIONS:
		history.pop_front()
	var path := _draft_dir(draft_id)
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path)) != OK:
		return {"error": "Draft folder is unavailable."}
	var snapshot := {
		"schema": 1,
		"draft_id": draft_id,
		"revision": next_revision,
		"updated_at_unix": int(Time.get_unix_time_from_system()),
		"prompt": prompt,
		"blueprint": candidate,
		"history": history,
		"approved_creature_id": approved_creature_id,
		"base_creature_revision": base_creature_revision,
	}
	var serialized := JSON.stringify(snapshot, "\t")
	if serialized.to_utf8_buffer().size() > MAX_SNAPSHOT_BYTES:
		return {"error": "Draft and revision history exceed 1 MiB."}
	var target := path.path_join("draft_%020d.json" % next_revision)
	var existing := DirAccess.open(path)
	if existing == null:
		return {"error": "Draft folder is unavailable."}
	for name in existing.get_files():
		if name == target.get_file() or name.begins_with(target.get_file() + ".tmp"):
			return {"error": "Published revision or interrupted draft temporary requires manual review; preserve evidence."}
	# A fresh same-directory name never truncates an interrupted earlier temp.
	var temporary := target + ".tmp." + Blueprint.uuid()
	var file := FileAccess.open(temporary, FileAccess.WRITE)
	if file == null:
		return {"error": "Could not create draft snapshot."}
	file.store_string(serialized)
	file.flush()
	var write_error: Error = file.get_error()
	file.close()
	if write_error != OK:
		return {"error": "Draft snapshot could not be flushed; preserve temporary for repair."}
	var checked := _read_snapshot(temporary)
	if not checked.get("error", "").is_empty() or int(checked.get("snapshot", {}).get("revision", -1)) != next_revision or str(checked.get("snapshot", {}).get("draft_id", "")) != draft_id:
		return {"error": "Draft temporary failed complete blueprint/history validation; preserve for repair."}
	if _deletion_pending(draft_id):
		return {"error": "Draft deletion appeared during save; preserve temporary for repair."}
	# Godot 4.7.2 flush is only fflush. The dedicated draft operation checks
	# exact bytes/identity, syncs file data, promotes atomically and syncs POSIX
	# parent/ancestor metadata, then reopens the installed revision. Windows
	# _commit + MoveFileExW WRITE_THROUGH is not a parent-directory guarantee.
	var helper := ProjectSettings.globalize_path("res://../tools/m523_durable_intent.py")
	var output: Array = []
	var executable := "python.exe" if OS.has_feature("windows") else "python3"
	var code := OS.execute(executable, [helper, "--publish-draft", ProjectSettings.globalize_path(temporary),
		ProjectSettings.globalize_path(target), serialized.sha256_text(), draft_id, str(next_revision)], output, true)
	if code != 0:
		push_warning("Draft publication helper exit %d: %s" % [code, str(output).substr(0, 400)])
		return {"error": "Draft durable publication failed; preserve snapshot and temporary for manual repair. Helper: " + str(output).substr(0, 240)}
	var installed := _read_snapshot(target)
	if not installed.get("error", "").is_empty() or int(installed.get("snapshot", {}).get("revision", -1)) != next_revision or str(installed.get("snapshot", {}).get("draft_id", "")) != draft_id:
		return {"error": "Published draft failed post-sync verification; preserve for repair."}
	_cleanup_old_snapshots(path)
	return {"error": "", "revision": next_revision, "updated_at_unix": snapshot.updated_at_unix}


func _cleanup_old_snapshots(path: String) -> void:
	var dir := DirAccess.open(path)
	if dir == null:
		return
	var snapshots := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("draft_") and file.ends_with(".json"):
			snapshots.append(file)
	snapshots.sort()
	while snapshots.size() > MAX_REVISIONS + 1:
		var obsolete: String = snapshots[0]
		snapshots.remove_at(0)
		dir.remove(obsolete)


func load_history(draft_id: String) -> Dictionary:
	var loaded := load_latest(draft_id)
	if not loaded.error.is_empty():
		return loaded
	var snapshots: Array = loaded.snapshot.history.duplicate(true)
	snapshots.append({
		"revision": int(loaded.snapshot.revision),
		"at_unix": int(loaded.snapshot.updated_at_unix),
		"blueprint": loaded.snapshot.blueprint.duplicate(true),
		"prompt": str(loaded.snapshot.prompt),
	})
	return {"error": "", "history": snapshots}


func find_by_creature_id(creature_id: String) -> Dictionary:
	for row in list_drafts():
		if str(row.get("approved_creature_id", "")) == creature_id:
			return load_latest(str(row.draft_id))
	return {"error": "No studio draft is linked to this creature."}


func delete_draft(draft_id: String, owner_confirmed: bool) -> String:
	if not owner_confirmed:
		return "Owner confirmation is required before deleting a draft."
	if not _valid_draft_id(draft_id):
		return "Draft ID is invalid."
	if not _ensure():
		return "Draft storage is unavailable."
	var helper := ProjectSettings.globalize_path("res://../tools/phase2_delete.py")
	var output: Array = []
	var executable := "python.exe" if OS.has_feature("windows") else "python3"
	var code := OS.execute(executable, [helper, "draft", ProjectSettings.globalize_path(directory), draft_id,
		ProjectSettings.globalize_path("user://approval_operations")], output, true)
	return "" if code == 0 else "Draft deletion needs repair; preserve tombstone and quarantine. " + str(output)
