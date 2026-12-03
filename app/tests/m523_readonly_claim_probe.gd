extends SceneTree
## Only read-only claim inspection. Never instantiate Main or call claim()/release().
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")

func _sha256(data: PackedByteArray) -> String:
	var hash := HashingContext.new()
	hash.start(HashingContext.HASH_SHA256)
	hash.update(data)
	return hash.finish().hex_encode()

func _initialize() -> void:
	var marker_path := OS.get_environment("M523_FORENSIC_MARKER")
	var file := FileAccess.open(marker_path, FileAccess.READ)
	if file == null:
		push_error("Read-only marker unavailable")
		quit(2)
		return
	var marker: Variant = JSON.parse_string(file.get_as_text())
	file.close()
	if typeof(marker) != TYPE_DICTIONARY or marker.get("checkpoint", "") not in ["intent_persisted", "old_habitat_detached"]:
		push_error("Read-only marker is invalid")
		quit(2)
		return
	var draft_dir := str(marker.get("draft_directory", ""))
	var operations := draft_dir.get_base_dir().path_join("operations")
	if draft_dir.is_empty() or not operations.begins_with("/var/tmp/") or not operations.ends_with("/operations"):
		push_error("Read-only operation path is invalid")
		quit(2)
		return
	var journal = Journal.new(operations)
	var pending: Array = []
	for item in journal.list_pending():
		pending.append({"key": item.get("key", ""), "error": item.get("error", ""),
			"state": item.get("state", ""), "operation_id": item.get("operation_id", "")})
	var claims: Array = []
	var dir := DirAccess.open(operations)
	if dir != null:
		var names := dir.get_directories()
		names.sort()
		for name in names:
			if not (name.contains(".claim") or name.contains(".reclaim")): continue
			var path := operations.path_join(name)
			var owner_path := path.path_join("owner.json")
			var owner := journal._owner_record(path)
			var children: Array = []
			var child_dir := DirAccess.open(path)
			if child_dir != null:
				for child in child_dir.get_files(): children.append(child)
				children.sort()
			var bytes := FileAccess.get_file_as_bytes(owner_path) if FileAccess.file_exists(owner_path) else PackedByteArray()
			claims.append({"path": path, "entries": children, "owner_exists": FileAccess.file_exists(owner_path),
				"owner_size": bytes.size(), "owner_sha256": _sha256(bytes),
				"owner_mtime_unix": FileAccess.get_modified_time(owner_path) if FileAccess.file_exists(owner_path) else 0,
				"pid": owner.get("pid", null), "process_identity": owner.get("process_start_ticks", null),
				"token_present": not str(owner.get("ownership_token", "")).is_empty(),
				"owner_status": journal._owner_status(owner)})
	var draft_validation: Array = []
	var draft_path := draft_dir.path_join(str(marker.get("draft_id", "")))
	var draft_files := DirAccess.open(draft_path)
	if draft_files != null:
		var names := draft_files.get_files()
		names.sort()
		var drafts = Drafts.new(draft_dir)
		for name in names:
			if not (name.ends_with(".json") or name.contains(".tmp")): continue
			var checked: Dictionary = drafts._read_snapshot(draft_path.path_join(name))
			draft_validation.append({"name": name, "validation_error": checked.get("error", ""),
				"revision": checked.get("snapshot", {}).get("revision", null)})
	print("M523 READONLY CLAIM PROBE: " + JSON.stringify({"operations": operations,
		"pending": pending, "claims": claims, "draft_validation": draft_validation,
		"draft_id": marker.get("draft_id", ""),
		"creature_id": marker.get("creature_id", ""), "operation_id": marker.get("operation_id", "")}))
	quit(0)
