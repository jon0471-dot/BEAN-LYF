extends RefCounted
## Local approval intent ledger. Independent Godot file stores are NOT one
## transaction; entries are immutable plans followed by verified step markers.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const SCHEMA := 1
const MAX_BYTES := 1048576
var directory: String

func _init(path: String = "user://approval_operations") -> void:
	directory = path

func _key(draft_id: String, draft_revision: int) -> String:
	return "%s_%020d" % [draft_id, draft_revision]

func _path(key: String) -> String:
	return directory.path_join(key + ".json")

func _write(key: String, value: Dictionary) -> String:
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) != OK:
		return "Approval journal directory cannot be created."
	var payload := JSON.stringify(value, "\t")
	if payload.to_utf8_buffer().size() > MAX_BYTES:
		return "Approval intent exceeds its 1 MiB safety bound."
	var destination := _path(key)
	var temporary := destination + ".tmp"
	var file := FileAccess.open(temporary, FileAccess.WRITE)
	if file == null:
		return "Approval journal temporary file cannot be opened."
	file.store_string(payload)
	file.flush()
	var status := file.get_error()
	file.close()
	if status != OK:
		return "Approval journal flush failed (%d)." % status
	if DirAccess.rename_absolute(ProjectSettings.globalize_path(temporary), ProjectSettings.globalize_path(destination)) != OK:
		return "Approval journal atomic promotion failed."
	var installed := FileAccess.open(destination, FileAccess.READ)
	if installed == null or installed.get_as_text() != payload:
		return "Approval journal installed bytes could not be verified."
	return ""

func _normalize_int(target: Dictionary, key: String) -> void:
	var value: Variant = target.get(key)
	if typeof(value) == TYPE_FLOAT and is_finite(float(value)) and floorf(float(value)) == float(value):
		target[key] = int(value)

func _normalize_blueprint(bp: Dictionary) -> void:
	for key in ["schema", "appearance_schema", "appearance_version"]:
		_normalize_int(bp, key)
	var body: Dictionary = bp.get("body", {})
	_normalize_int(body, "eyes")
	var anatomy: Dictionary = body.get("anatomy", {})
	for key in ["fins", "wings", "limbs", "tails", "horns", "ears", "spikes", "segments", "heads"]:
		_normalize_int(anatomy, key)
	for appendage in anatomy.get("appendages", []):
		if typeof(appendage) == TYPE_DICTIONARY:
			_normalize_int(appendage, "count")
	var growth: Dictionary = bp.get("growth", {})
	_normalize_int(growth, "experience_to_grow")

func load_intent(draft_id: String, draft_revision: int) -> Dictionary:
	if not Blueprint.valid_id(draft_id) or draft_revision < 0:
		return {"error": "Approval journal key is invalid."}
	var key := _key(draft_id, draft_revision)
	if not FileAccess.file_exists(_path(key)):
		return {"error": "Approval intent not found."}
	var file := FileAccess.open(_path(key), FileAccess.READ)
	if file == null or file.get_length() > MAX_BYTES:
		return {"error": "Approval intent cannot be read or exceeds the safety bound."}
	var value_data: Variant = JSON.parse_string(file.get_as_text())
	if typeof(value_data) != TYPE_DICTIONARY:
		return {"error": "Approval intent schema is invalid."}
	var value: Dictionary = value_data
	if int(value.get("schema", -1)) != SCHEMA:
		return {"error": "Approval intent schema is invalid."}
	if str(value.get("draft_id", "")) != draft_id or int(value.get("draft_revision", -1)) != draft_revision or not Blueprint.valid_id(str(value.get("operation_id", ""))) or not Blueprint.valid_id(str(value.get("creature_id", ""))):
		return {"error": "Approval intent identity is invalid."}
	var serialized := str(value.get("blueprint_json", ""))
	if serialized.sha256_text() != str(value.get("blueprint_sha256", "")):
		return {"error": "Approval blueprint digest mismatch; preserve for manual repair."}
	var candidate_data: Variant = JSON.parse_string(serialized)
	if typeof(candidate_data) != TYPE_DICTIONARY:
		return {"error": "Approval blueprint snapshot is malformed."}
	var candidate: Dictionary = TypedBlueprint.migrate(candidate_data)
	_normalize_blueprint(candidate)
	if str(candidate.get("id", "")) != str(value.creature_id) or not TypedBlueprint.validate(candidate).is_empty():
		return {"error": "Approval blueprint snapshot failed validation."}
	if typeof(value.get("plan")) != TYPE_DICTIONARY or typeof(value.get("steps")) != TYPE_ARRAY:
		return {"error": "Approval plan or step log is invalid."}
	var plan_json := str(value.get("plan_json", ""))
	if plan_json.sha256_text() != str(value.get("plan_sha256", "")):
		return {"error": "Approval plan digest mismatch; preserve for manual repair."}
	var verified_plan: Variant = JSON.parse_string(plan_json)
	if typeof(verified_plan) != TYPE_DICTIONARY or JSON.stringify(verified_plan) != JSON.stringify(value.plan):
		return {"error": "Approval plan snapshot conflicts with its digest."}
	if str(value.get("state", "")) not in ["PREPARED", "APPLYING", "RECONCILING", "REPAIR_REQUIRED", "SYNC_PENDING", "COMPLETED"]:
		return {"error": "Approval state is invalid."}
	if not Blueprint.valid_id(str(value.get("outbox_event_id", ""))):
		return {"error": "Approval event identity is invalid."}
	value["blueprint"] = candidate
	value["error"] = ""
	return value

func list_pending() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	var dir := DirAccess.open(directory)
	if dir == null:
		return result
	for name in dir.get_files():
		if not name.ends_with(".json"):
			continue
		var pieces := name.trim_suffix(".json").split("_")
		if pieces.size() != 2 or not Blueprint.valid_id(pieces[0]) or not pieces[1].is_valid_int():
			continue
		var loaded := load_intent(pieces[0], int(pieces[1]))
		if loaded.get("error", "").is_empty() and str(loaded.get("state", "")) != "COMPLETED":
			result.append(loaded)
		elif not loaded.get("error", "").is_empty():
			result.append({"error": str(loaded.error), "key": name})
	return result

func prepare(draft_id: String, draft_revision: int, creature_id: String, blueprint: Dictionary, plan: Dictionary) -> Dictionary:
	if not Blueprint.valid_id(draft_id) or not Blueprint.valid_id(creature_id) or draft_revision < 0 or not TypedBlueprint.validate(blueprint).is_empty():
		return {"error": "Approval intent parameters failed validation."}
	var present := load_intent(draft_id, draft_revision)
	if present.get("error", "") != "Approval intent not found.":
		return present
	var timestamp := int(Time.get_unix_time_from_system())
	var serialized := JSON.stringify(blueprint)
	var plan_json := JSON.stringify(plan)
	var entry := {"schema": SCHEMA, "operation_id": Blueprint.uuid(), "owner": "local_user",
		"draft_id": draft_id, "draft_revision": draft_revision,
		"creature_id": creature_id, "blueprint_json": serialized,
		"blueprint_sha256": serialized.sha256_text(), "plan": plan,
		"plan_json": plan_json, "plan_sha256": plan_json.sha256_text(),
		"state": "PREPARED", "steps": [], "created_unix": timestamp,
		"updated_unix": timestamp, "diagnostic": "", "outbox_event_id": Blueprint.uuid()}
	var error := _write(_key(draft_id, draft_revision), entry)
	if not error.is_empty():
		return {"error": error}
	return load_intent(draft_id, draft_revision)

func mark(entry: Dictionary, step: String, state: String = "APPLYING", diagnostic: String = "") -> Dictionary:
	var draft_id := str(entry.get("draft_id", ""))
	var draft_revision := int(entry.get("draft_revision", -1))
	var latest := load_intent(draft_id, draft_revision)
	if not latest.get("error", "").is_empty():
		return latest
	if str(latest.operation_id) != str(entry.get("operation_id", "")):
		return {"error": "Approval operation identity changed."}
	if not step.is_empty() and not latest.steps.has(step):
		latest.steps.append(step)
	latest.erase("blueprint")
	latest.erase("error")
	latest.state = state
	latest.diagnostic = diagnostic
	latest.updated_unix = int(Time.get_unix_time_from_system())
	var error := _write(_key(draft_id, draft_revision), latest)
	if not error.is_empty():
		return {"error": error}
	return load_intent(draft_id, draft_revision)
