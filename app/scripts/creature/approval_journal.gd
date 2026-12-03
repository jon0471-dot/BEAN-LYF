extends RefCounted
## Local approval intent ledger. Independent Godot file stores are NOT one
## transaction; entries are immutable plans followed by verified step markers.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const SCHEMA := 1
const MAX_BYTES := 1048576
var directory: String
static var _held_tokens: Dictionary = {}

func _init(path: String = "user://approval_operations") -> void:
	directory = path

func _key(draft_id: String, draft_revision: int) -> String:
	return "%s_%020d" % [draft_id, draft_revision]

func _path(key: String) -> String:
	return directory.path_join(key + ".json")

func _claim_path(id: String, revision: int, kind: String) -> String:
	# Kind is persisted in the filename, never inferred from revision zero.
	return ProjectSettings.globalize_path(directory.path_join(_key(id, revision) +
		(".creature.claim" if kind == "creature" else ".claim")))

func claim_creature(creature_id: String) -> String:
	if not Blueprint.valid_id(creature_id):
		return "Invalid creature claim identity."
	return claim(creature_id, 0, "creature")

func _valid_owner_record(owner: Dictionary) -> bool:
	return int(owner.get("pid", 0)) > 0 and not str(owner.get("process_start_ticks", "")).is_empty() and Blueprint.valid_id(str(owner.get("ownership_token", "")))

## mkdir on a local filesystem is an atomic cross-process claim. A winner
## holds the operation through acknowledgement; a killed owner leaves evidence
## which a fresh process may re-claim only after verifying its PID is dead.
## This is NOT a power-loss transaction or a distributed store lock.
func _process_identity(pid: int) -> String:
	# Linux procfs start ticks distinguish a still-live unrelated process from
	# a recycled PID. PID liveness alone is not ownership evidence.
	if not OS.has_feature("linux"):
		return ""
	var file := FileAccess.open("/proc/%d/stat" % pid, FileAccess.READ)
	if file == null:
		return ""
	# procfs reports a zero st_size even though stat contains a line; reading
	# by file length (get_as_text) would store an empty identity and block replay.
	var stat := file.get_line()
	var end := stat.rfind(") ")
	if end < 0:
		return ""
	var fields := stat.substr(end + 2).split(" ", false)
	if fields.size() <= 19 or not fields[19].is_valid_int():
		return ""
	# A restarted OS may allocate the same PID and procfs start ticks again.
	# Bind the instance to this boot, not merely this process counter.
	var boot := FileAccess.open("/proc/sys/kernel/random/boot_id", FileAccess.READ)
	if boot == null:
		return ""
	var boot_id := boot.get_line().strip_edges()
	if not Blueprint.valid_id(boot_id):
		return ""
	return boot_id + ":" + fields[19]

func _windows_probe(pid: int) -> Dictionary:
	# PowerShell reads the native Windows process creation timestamp. Any probe
	# error is UNKNOWN, not proof that the PID is dead. Never use PID-only liveness.
	var script := ProjectSettings.globalize_path("res://../tools/windows/approval/Probe-ApprovalOwner.ps1")
	var output: Array = []
	var code := OS.execute("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, str(pid)], output, true)
	if code != 0 or output.size() != 1:
		return {"status": "unknown", "identity": ""}
	var line := str(output[0]).strip_edges()
	if line == "dead":
		return {"status": "dead", "identity": ""}
	if line.begins_with("alive|windows-start:") and line.split("\n").size() == 1:
		return {"status": "alive", "identity": line.trim_prefix("alive|")}
	return {"status": "unknown", "identity": ""}

func _current_identity() -> String:
	if OS.has_feature("windows"):
		var probe := _windows_probe(OS.get_process_id())
		return str(probe.identity) if probe.status == "alive" else ""
	return _process_identity(OS.get_process_id())

func _owner_status(metadata: Dictionary) -> String:
	var pid := int(metadata.get("pid", 0))
	if pid <= 0:
		return "unknown"
	var recorded := str(metadata.get("process_start_ticks", ""))
	if recorded.is_empty():
		return "unknown"
	if OS.has_feature("windows"):
		var probe := _windows_probe(pid)
		if probe.status == "unknown":
			return "unknown"
		if probe.status == "dead":
			return "stale"
		return "live" if probe.identity == recorded else "stale"
	if OS.has_feature("linux"):
		# Godot OS.is_process_running() on Unix only tracks CHILD processes;
		# it reports false for this process and other live claim owners. Never
		# interpret that false result as proof that a PID is dead.
		if DirAccess.open("/proc") == null:
			return "unknown"
		var present := DirAccess.dir_exists_absolute("/proc/%d" % pid)
		# Old start-tick-only records cannot prove same-boot ownership.
		if not recorded.contains(":"):
			return "unknown" if present else "stale"
		var actual := _process_identity(pid)
		if actual == recorded:
			return "live"
		if actual.is_empty() and present:
			return "unknown"
		return "stale"
	return "unknown"

func _is_mine(path: String, owner: Dictionary) -> bool:
	var token := str(owner.get("ownership_token", ""))
	return not token.is_empty() and str(_held_tokens.get(path, "")) == token and int(owner.get("pid", 0)) == OS.get_process_id() and _owner_status(owner) == "live"

func _owner_alive(metadata: Dictionary) -> bool:
	# Unknown is never permission to reclaim.
	return _owner_status(metadata) != "stale"

func _claim_checkpoint(_stage: String, _path: String) -> void:
	pass # overridable test-only post-write pause; production performs no action

func _owner_record(path: String) -> Dictionary:
	var file := FileAccess.open(path.path_join("owner.json"), FileAccess.READ)
	if file == null:
		return {}
	var parser := JSON.new()
	if parser.parse(file.get_as_text()) != OK or typeof(parser.data) != TYPE_DICTIONARY:
		return {}
	return parser.data

func _publish_owner(path: String) -> String:
	# Build and flush owner evidence BEFORE making the canonical claim visible.
	# Atomic same-directory rename of a non-empty directory cannot replace a
	# competing non-empty published claim on the tested local filesystems.
	var pending := path + ".candidate." + Blueprint.uuid()
	if DirAccess.make_dir_absolute(pending) != OK:
		return "Claim candidate directory cannot be created."
	var token := Blueprint.uuid()
	var error := _record_owner(pending, token)
	if not error.is_empty():
		return error # preserve candidate for inspection
	_claim_checkpoint("owner_metadata_committed", pending)
	if DirAccess.rename_absolute(pending, path) != OK:
		return "Another process owns this approval; retry after it completes."
	if not _sync_claim_metadata(path.get_base_dir(), "--sync-directory"):
		return "Published claim directory could not be durably synchronized; preserve for manual repair."
	_held_tokens[path] = token
	_claim_checkpoint("claim_published", path)
	return ""

func _recover_reclaimer(guard: String) -> String:
	if DirAccess.open(guard) == null:
		return ""
	var owner := _owner_record(guard)
	if not _valid_owner_record(owner):
		return "Approval reclaimer metadata is invalid; preserve for manual repair."
	if _owner_status(owner) == "unknown":
		return "Approval reclaimer identity cannot be verified; preserve for manual repair."
	if _owner_alive(owner):
		return "Another process is reclaiming this approval; retry."
	if DirAccess.rename_absolute(guard, guard + ".stale." + Blueprint.uuid()) != OK:
		return "Approval reclaimer ownership changed; retry."
	return ""

func claim(draft_id: String, revision: int, kind: String = "operation") -> String:
	if not Blueprint.valid_id(draft_id) or revision < 0 or kind not in ["operation", "creature"] or (kind == "creature" and revision != 0):
		return "Approval claim identity is invalid."
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) != OK:
		return "Approval journal directory is unavailable."
	var path := _claim_path(draft_id, revision, kind)
	if kind == "creature" and (DirAccess.open(_claim_path(draft_id, 0, "operation")) != null or DirAccess.open(_claim_path(draft_id, 0, "operation") + ".reclaim") != null):
		return "Legacy revision-zero claim is ambiguous; preserve for manual repair."
	var guard := path + ".reclaim"
	var guard_error := _recover_reclaimer(guard)
	if not guard_error.is_empty():
		return guard_error
	if DirAccess.open(path) == null:
		return _publish_owner(path)
	var owner := _owner_record(path)
	if not _valid_owner_record(owner):
		return "Approval claim owner metadata is invalid; preserve for manual repair."
	if _is_mine(path, owner):
		return ""
	_claim_checkpoint("owner_validated", path)
	if _owner_status(owner) == "unknown":
		return "Approval owner identity cannot be verified; preserve for manual repair."
	if _owner_alive(owner):
		return "Another process owns this approval; retry after it completes."
	# A reclaimer is itself published with complete owner evidence. A crash at
	# any takeover boundary leaves a recoverable guard and the old intent.
	guard_error = _publish_owner(guard)
	if not guard_error.is_empty():
		return guard_error
	_claim_checkpoint("reclaimer_acquired", guard)
	var current := _owner_record(path)
	_claim_checkpoint("reclaimer_validated", guard)
	if current.is_empty() or current != owner or _owner_alive(current):
		_release_owner_dir(guard)
		return "Approval claim owner changed during reclamation; retry."
	var stale := path + ".stale." + Blueprint.uuid()
	if DirAccess.rename_absolute(path, stale) != OK:
		_release_owner_dir(guard)
		return "Approval claim changed during recovery; retry."
	_claim_checkpoint("stale_claim_archived", stale)
	var result := _publish_owner(path)
	if not result.is_empty():
		return result # guard retained for a later verified reclaimer
	_claim_checkpoint("takeover_published", path)
	var released := _release_owner_dir(guard)
	return released if not released.is_empty() else ""

func _release_owner_dir(path: String) -> String:
	if not _is_mine(path, _owner_record(path)):
		return "Claim retirement denied: owner identity or token changed."
	# Retirement is one atomic rename; cleanup of the old directory cannot
	# leave an ownerless published claim that blocks recovery.
	var archived := path + ".released." + Blueprint.uuid()
	if DirAccess.rename_absolute(path, archived) != OK:
		return "Claim retirement could not be promoted; preserve for repair."
	_held_tokens.erase(path)
	_claim_checkpoint("claim_retired", archived)
	# Preserve released ownership evidence, just like stale-owner archives.
	# Neither archive is a published lock or permission to reclaim another.
	return ""

func _record_owner(path: String, token: String) -> String:
	var identity := _current_identity()
	if identity.is_empty():
		return "Approval owner process identity unavailable; refuse PID-only claim."
	var owner := FileAccess.open(path.path_join("owner.json"), FileAccess.WRITE)
	if owner == null:
		return "Approval claim owner cannot be recorded; preserve claim for repair."
	owner.store_string(JSON.stringify({"pid": OS.get_process_id(), "process_start_ticks": identity, "ownership_token": token, "at_unix": int(Time.get_unix_time_from_system())}))
	owner.flush()
	var status := owner.get_error()
	owner.close()
	if status != OK:
		return "Approval claim owner cannot be flushed; preserve claim for repair."
	if not _sync_claim_metadata(path.path_join("owner.json"), "--sync-owner"):
		return "Approval claim owner cannot be durably synchronized; preserve for repair."
	return ""

func _sync_claim_metadata(path: String, option: String) -> bool:
	var helper := ProjectSettings.globalize_path("res://../tools/m523_durable_intent.py")
	var executable := "python.exe" if OS.has_feature("windows") else "python3"
	var output: Array = []
	return OS.execute(executable, [helper, option, path], output, true) == 0

func release_creature_claim(creature_id: String) -> String:
	if not Blueprint.valid_id(creature_id):
		return "Invalid creature claim identity."
	return _release_claim(creature_id, 0, "creature")

func _release_claim(draft_id: String, revision: int, kind: String = "operation") -> String:
	var path := _claim_path(draft_id, revision, kind)
	var owner := _owner_record(path)
	if not _is_mine(path, owner):
		return "Completed approval claim belongs to another process or is unreadable."
	return _release_owner_dir(path)

func _write(key: String, value: Dictionary) -> String:
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(directory)) != OK:
		return "Approval journal directory cannot be created."
	var payload := JSON.stringify(value, "\t")
	if payload.to_utf8_buffer().size() > MAX_BYTES:
		return "Approval intent exceeds its 1 MiB safety bound."
	var destination := _path(key)
	# Unique temporary names preserve interrupted writes for inspection; an
	# incomplete old temporary must never be silently reused or truncated.
	var temporary := destination + ".tmp." + Blueprint.uuid()
	var file := FileAccess.open(temporary, FileAccess.WRITE)
	if file == null:
		return "Approval journal temporary file cannot be opened."
	file.store_string(payload)
	file.flush()
	var status := file.get_error()
	file.close()
	if status != OK:
		return "Approval journal flush failed (%d)." % status
	# Godot 4.7.2 flush() only calls fflush() on Unix AND Windows; even a
	# successful close + same-directory rename can expose a zero-length file
	# after a whole-guest crash on ext4. The small native helper validates the
	# exact bytes, fsyncs the file, atomically promotes, fsyncs the POSIX parent
	# directory, then reopens and verifies the installed JSON. It NEVER removes
	# a damaged original or interrupted temporary. Windows uses _commit and
	# MoveFileExW WRITE_THROUGH but cannot promise parent-directory fsync.
	var helper := ProjectSettings.globalize_path("res://../tools/m523_durable_intent.py")
	var output: Array = []
	var executable := "python.exe" if OS.has_feature("windows") else "python3"
	var code := OS.execute(executable, [helper, ProjectSettings.globalize_path(temporary),
		ProjectSettings.globalize_path(destination), payload.sha256_text(), str(value.get("operation_id", ""))], output, true)
	if code != 0:
		return "Approval intent durable publication failed; preserve original and temporary for manual repair."
	var installed := load_intent(str(value.get("draft_id", "")), int(value.get("draft_revision", -1)))
	if not installed.get("error", "").is_empty() or str(installed.get("operation_id", "")) != str(value.get("operation_id", "")):
		return "Approval intent post-publication validation failed; preserve for manual repair."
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
		# An interrupted prepare may leave an unsynced but parseable .tmp file.
		# Preserve it; never assign a fresh operation UUID over that evidence.
		var parent := DirAccess.open(directory)
		if parent != null:
			for name in parent.get_files():
				if name == key + ".json.tmp" or name.begins_with(key + ".json.tmp."):
					return {"error": "Interrupted approval intent temporary exists; preserve for manual repair."}
		return {"error": "Approval intent not found."}
	var file := FileAccess.open(_path(key), FileAccess.READ)
	if file == null or file.get_length() > MAX_BYTES:
		return {"error": "Approval intent cannot be read or exceeds the safety bound."}
	var parser := JSON.new()
	if parser.parse(file.get_as_text()) != OK:
		return {"error": "Approval intent is truncated or invalid JSON; preserve for manual repair."}
	var value_data: Variant = parser.data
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
	if str(value.get("delivery_state", "DELIVERY_PENDING")) not in ["EVENT_COMMITTED", "DELIVERY_PENDING", "DELIVERY_IN_FLIGHT", "DELIVERY_ATTEMPTED", "REMOTE_ACK_RECEIVED", "ACK_PERSIST_PENDING", "ACKNOWLEDGED", "RECONCILIATION_REQUIRED"]:
		return {"error": "Approval delivery state is invalid."}
	value["blueprint"] = candidate
	value["error"] = ""
	return value

func list_pending() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	var dir := DirAccess.open(directory)
	if dir == null:
		return result
	for name in dir.get_directories():
		if name.ends_with(".reclaim"):
			result.append({"error": "Interrupted approval claim reclaimer; preserve for manual repair.", "key": name, "state": "REPAIR_REQUIRED"})
		elif name.ends_with(".creature.claim"):
			var creature_key := name.trim_suffix(".creature.claim").split("_")
			var owner := _owner_record(directory.path_join(name))
			if creature_key.size() != 2 or not Blueprint.valid_id(creature_key[0]) or creature_key[1] != "%020d" % 0 or not _valid_owner_record(owner):
				result.append({"error": "Creature serialization claim identity or owner is invalid; preserve for manual repair.", "key": name, "state": "REPAIR_REQUIRED"})
			elif _owner_status(owner) == "unknown":
				result.append({"error": "Creature serialization owner identity cannot be verified; preserve for manual repair.", "key": name, "state": "REPAIR_REQUIRED"})
		elif name.ends_with(".claim") and not FileAccess.file_exists(_path(name.trim_suffix(".claim"))):
			result.append({"error": "Approval claim exists without committed intent; preserve for manual repair.", "key": name, "state": "REPAIR_REQUIRED"})
		elif name.ends_with(".claim"):
			var claim_key := name.trim_suffix(".claim")
			var parts := claim_key.split("_")
			if parts.size() == 2 and Blueprint.valid_id(parts[0]) and parts[1].is_valid_int():
				var completed := load_intent(parts[0], int(parts[1]))
				if completed.get("error", "").is_empty() and completed.get("state", "") == "COMPLETED":
					result.append({"error": "Completed intent retains an interrupted claim release; preserve for manual review.", "key": name, "state": "REPAIR_REQUIRED"})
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
			result.append({"error": str(loaded.error), "key": name, "state": "REPAIR_REQUIRED"})
	return result

func prepare(draft_id: String, draft_revision: int, creature_id: String, blueprint: Dictionary, plan: Dictionary) -> Dictionary:
	if not Blueprint.valid_id(draft_id) or not Blueprint.valid_id(creature_id) or draft_revision < 0 or not TypedBlueprint.validate(blueprint).is_empty():
		return {"error": "Approval intent parameters failed validation."}
	var present := load_intent(draft_id, draft_revision)
	if present.get("error", "") != "Approval intent not found.":
		return present
	var claim_error := claim(draft_id, draft_revision)
	if not claim_error.is_empty():
		return {"error": claim_error}
	# Re-check after the atomic claim: a competing owner may have installed an
	# intent before we acquired the claim. Never replace it with another UUID.
	present = load_intent(draft_id, draft_revision)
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
		"updated_unix": timestamp, "diagnostic": "", "outbox_event_id": Blueprint.uuid(), "delivery_state": "DELIVERY_PENDING"}
	var error := _write(_key(draft_id, draft_revision), entry)
	if not error.is_empty():
		return {"error": error}
	return load_intent(draft_id, draft_revision)

func record_revision_conflict(draft_id: String, draft_revision: int, creature_id: String, blueprint: Dictionary, expected_revision: int, actual_revision: int) -> Dictionary:
	# A losing draft is retained unchanged; its immutable intent makes the
	# resolution-required state discoverable on the next startup/retry.
	var entry := prepare(draft_id, draft_revision, creature_id, blueprint,
		{"conflict": "stale_creature_revision", "base_creature_revision": expected_revision, "observed_creature_revision": actual_revision})
	if not entry.get("error", "").is_empty() or str(entry.get("state", "")) == "REPAIR_REQUIRED":
		return entry
	return mark(entry, "", "REPAIR_REQUIRED", "A different draft owns or advanced this creature revision; preserve both drafts and explicitly create a new draft from the latest approved creature.")

func mark_delivery(entry: Dictionary, delivery: String) -> Dictionary:
	var draft_id := str(entry.get("draft_id", ""))
	var revision := int(entry.get("draft_revision", -1))
	var current := load_intent(draft_id, revision)
	if not current.get("error", "").is_empty() or str(current.get("operation_id", "")) != str(entry.get("operation_id", "")):
		return {"error": "Approval delivery operation changed or is unreadable."}
	if not claim(draft_id, revision).is_empty():
		return {"error": "Another approval owner holds the delivery claim."}
	if delivery not in ["EVENT_COMMITTED", "DELIVERY_PENDING", "DELIVERY_IN_FLIGHT", "DELIVERY_ATTEMPTED", "REMOTE_ACK_RECEIVED", "ACK_PERSIST_PENDING", "ACKNOWLEDGED", "RECONCILIATION_REQUIRED"]:
		return {"error": "Unsupported approval delivery state."}
	current.erase("blueprint")
	current.erase("error")
	current.delivery_state = delivery
	current.updated_unix = int(Time.get_unix_time_from_system())
	var error := _write(_key(draft_id, revision), current)
	return {"error": error} if not error.is_empty() else load_intent(draft_id, revision)

func mark(entry: Dictionary, step: String, state: String = "APPLYING", diagnostic: String = "") -> Dictionary:
	var draft_id := str(entry.get("draft_id", ""))
	var draft_revision := int(entry.get("draft_revision", -1))
	var latest := load_intent(draft_id, draft_revision)
	if not latest.get("error", "").is_empty():
		return latest
	if str(latest.operation_id) != str(entry.get("operation_id", "")):
		return {"error": "Approval operation identity changed."}
	if str(latest.state) == "COMPLETED":
		return latest if state == "COMPLETED" else {"error": "Completed approval cannot be reopened."}
	var claim_error := claim(draft_id, draft_revision)
	if not claim_error.is_empty():
		return {"error": claim_error}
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
	var installed := load_intent(draft_id, draft_revision)
	if installed.get("error", "").is_empty() and state == "COMPLETED":
		var released := _release_claim(draft_id, draft_revision)
		if not released.is_empty():
			return {"error": released}
	return installed
