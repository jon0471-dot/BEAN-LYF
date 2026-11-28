extends RefCounted
## Versioned, immutable local settings snapshots. Not an entity database.

const SCHEMA_VERSION := 1
const DEFAULTS := {"text_scale": 100, "start_page": "home"}
const VALID_SCALES := [100, 110, 125]
const VALID_PAGES := ["home", "collection", "settings"]
var directory: String
var lock_release_failed := false

func _init(path: String = "user://settings") -> void:
	directory = path

func _ensure_directory() -> Error:
	return DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory))

func _open_directory() -> DirAccess:
	return DirAccess.open(directory)

func _files():
	var dir := _open_directory()
	if dir == null:
		return null
	var result := PackedStringArray()
	for file in dir.get_files():
		if file.begins_with("settings_") and file.ends_with(".cfg") and file.length() == 33:
			var sequence := file.substr(9, 20)
			if sequence.is_valid_int() and int(sequence) >= 1:
				result.append(file)
	result.sort()
	return result

func valid(values: Dictionary) -> bool:
	return values.has("text_scale") and typeof(values["text_scale"]) == TYPE_INT and values["text_scale"] in VALID_SCALES and values.has("start_page") and typeof(values["start_page"]) == TYPE_STRING and values["start_page"] in VALID_PAGES

func load_settings() -> Dictionary:
	var err := _ensure_directory()
	if err != OK:
		return {"values": DEFAULTS.duplicate(), "warning": "Settings folder is unavailable. Changes cannot be saved.", "writable": false, "revision": 0}
	var files = _files()
	if files == null:
		return {"values": DEFAULTS.duplicate(), "warning": "Settings folder cannot be read. Existing snapshots were preserved; saving is disabled.", "writable": false, "revision": 0}
	var revision := int(files[files.size() - 1].substr(9, 20)) if not files.is_empty() else 0
	files.reverse()
	var damaged := false
	for file in files:
		var path := directory.path_join(file)
		var input := FileAccess.open(path, FileAccess.READ)
		if input == null or input.get_length() > 65536:
			damaged = true
			continue
		input.close()
		var config := ConfigFile.new()
		if config.load(path) != OK:
			damaged = true
			continue
		var schema = config.get_value("settings", "schema", 0)
		if typeof(schema) != TYPE_INT or schema < 1:
			damaged = true
			continue
		if schema > SCHEMA_VERSION:
			return {"values": DEFAULTS.duplicate(), "warning": "Settings were created by a newer version. They remain untouched; saving is disabled.", "writable": false, "revision": revision}
		var values := {"text_scale": config.get_value("settings", "text_scale", null), "start_page": config.get_value("settings", "start_page", null)}
		if not valid(values):
			damaged = true
			continue
		return {"values": values, "warning": "A newer settings snapshot could not be read; the last valid snapshot was restored." if damaged else "", "writable": true, "revision": revision}
	return {"values": DEFAULTS.duplicate(), "warning": "Settings could not be read. Defaults are active; existing snapshots were preserved." if damaged else "", "writable": true, "revision": revision}

func recovery_points() -> Array[Dictionary]:
	# Only offer complete, supported snapshots. Never delete or edit originals.
	var points: Array[Dictionary] = []
	if _ensure_directory() != OK:
		return points
	var files = _files()
	if files == null:
		return points
	files.reverse()
	for file in files:
		var path := directory.path_join(file)
		var input := FileAccess.open(path, FileAccess.READ)
		if input == null or input.get_length() > 65536:
			continue
		input.close()
		var config := ConfigFile.new()
		if config.load(path) != OK:
			continue
		var schema = config.get_value("settings", "schema", 0)
		if typeof(schema) != TYPE_INT or schema != SCHEMA_VERSION:
			continue
		var values := {"text_scale": config.get_value("settings", "text_scale", null), "start_page": config.get_value("settings", "start_page", null)}
		if valid(values):
			points.append({"file": file, "revision": int(file.substr(9, 20)), "values": values})
	return points

func save_settings(values: Dictionary, expected_revision: int) -> Error:
	lock_release_failed = false
	if not valid(values) or expected_revision < 0:
		return ERR_INVALID_DATA
	if _ensure_directory() != OK:
		return ERR_UNAVAILABLE
	# Atomic directory creation serializes writers on the same filesystem. A
	# crash can leave the directory behind; never remove a lock we did not own.
	var lock_path := ProjectSettings.globalize_path(directory.path_join(".settings-save-lock"))
	var locked := DirAccess.make_dir_absolute(lock_path)
	if locked != OK:
		return ERR_BUSY if locked == ERR_ALREADY_EXISTS else locked
	var result := _save_locked(values, expected_revision)
	lock_release_failed = DirAccess.remove_absolute(lock_path) != OK
	return result

func _save_locked(values: Dictionary, expected_revision: int) -> Error:
	var current := load_settings()
	if not current["writable"]:
		return ERR_UNAVAILABLE
	if current["revision"] != expected_revision:
		return ERR_ALREADY_IN_USE
	if expected_revision >= 9223372036854775806:
		return ERR_OUT_OF_MEMORY
	var next := expected_revision + 1
	var target := directory.path_join("settings_%020d.cfg" % next)
	if FileAccess.file_exists(target):
		return ERR_ALREADY_EXISTS
	var temporary := directory.path_join("pending_%020d_%08x.tmp" % [next, randi()])
	if FileAccess.file_exists(temporary):
		return ERR_ALREADY_EXISTS
	var config := ConfigFile.new()
	config.set_value("settings", "schema", SCHEMA_VERSION)
	config.set_value("settings", "text_scale", values["text_scale"])
	config.set_value("settings", "start_page", values["start_page"])
	var err := config.save(temporary)
	if err != OK:
		return err
	# A completed new snapshot is promoted while the writer lock is held.
	# Older snapshots and interrupted temporary files are never deleted.
	return DirAccess.rename_absolute(ProjectSettings.globalize_path(temporary), ProjectSettings.globalize_path(target))
