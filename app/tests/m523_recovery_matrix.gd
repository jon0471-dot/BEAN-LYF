extends SceneTree
## Test-only post-write pause; the external controller terminates this process.
const Main = preload("res://scripts/main.gd")
const Repo = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const DRAFT_ID := "b9131b19-5e2b-4b90-82b8-54ca314c61fa"
const STEPS := ["intent_persisted", "typed_archive", "catalog_index", "target_habitat", "life_profile", "old_habitat_detached", "outbox_enqueued", "outbox_acknowledged", "studio_draft_link"]

class CheckpointJournal extends Journal:
	func _checkpoint(step: String, entry: Dictionary) -> void:
		if OS.get_environment("M523_MATRIX_CHECKPOINT") != step or OS.get_environment("M523_MATRIX_PHASE") not in ["kill", "recovery_kill"]: return
		var marker := FileAccess.open(OS.get_environment("M523_MATRIX_MARKER"), FileAccess.WRITE)
		if marker == null: return
		marker.store_string(JSON.stringify({"checkpoint": step, "operation_id": str(entry.operation_id),
			"creature_id": str(entry.creature_id), "event_id": str(entry.outbox_event_id),
			"draft_revision": int(entry.draft_revision), "draft_id": str(entry.draft_id),
			"draft_directory": OS.get_environment("M523_MATRIX_DRAFT_DIR"), "journal_state": str(entry.state),
			"pid": OS.get_process_id(), "blueprint_sha256": str(entry.blueprint_sha256),
			"delivery_state": str(entry.get("delivery_state", ""))}))
		marker.flush()
		marker.close()
		# Read-only SSH inspections under TCG may exceed 30 seconds. Keep the
		# owner at the actual checkpoint until the disposable VM is killed.
		OS.delay_msec(180000 if OS.get_environment("M523_DRAFT_FORENSICS") == "1" else 30000)
	func prepare(draft_id: String, revision: int, creature_id: String, blueprint: Dictionary, plan: Dictionary) -> Dictionary:
		var entry: Dictionary = super.prepare(draft_id, revision, creature_id, blueprint, plan)
		if entry.get("error", "").is_empty(): _checkpoint("intent_persisted", entry)
		return entry
	func mark(entry: Dictionary, step: String, state: String = "APPLYING", diagnostic: String = "") -> Dictionary:
		var updated: Dictionary = super.mark(entry, step, state, diagnostic)
		if updated.get("error", "").is_empty(): _checkpoint(step, updated)
		return updated

func _initialize() -> void:
	await run_matrix()
	quit(0)

func _fail(message: String, code: int) -> void:
	push_error("M523 MATRIX ERROR: " + message)
	quit(code)

func _sha256(data: PackedByteArray) -> String:
	var hash := HashingContext.new()
	hash.start(HashingContext.HASH_SHA256)
	hash.update(data)
	return hash.finish().hex_encode()

func _claim_observation(journal: Journal, base: String, label: String) -> void:
	# Diagnostic only: list_pending() and _owner_record() never reclaim claims.
	var pending: Array = []
	for item in journal.list_pending():
		pending.append({"key": item.get("key", ""), "error": item.get("error", "")})
	var claims: Array = []
	var directory := ProjectSettings.globalize_path(base.path_join("operations"))
	var dir := DirAccess.open(directory)
	if dir != null:
		var names := dir.get_directories()
		names.sort()
		for name in names:
			if not name.contains(".claim") and not name.contains(".reclaim"): continue
			var path := directory.path_join(name)
			var owner := journal._owner_record(path)
			var owner_path := path.path_join("owner.json")
			var raw := FileAccess.get_file_as_bytes(owner_path) if FileAccess.file_exists(owner_path) else PackedByteArray()
			claims.append({"name": name, "owner_size": raw.size(), "owner_sha256": _sha256(raw),
				"pid": owner.get("pid", null), "process_identity": owner.get("process_start_ticks", null),
				"token_present": not str(owner.get("ownership_token", "")).is_empty(),
				"status": journal._owner_status(owner)})
	print("M523 CLAIM LIFECYCLE: " + JSON.stringify({"label": label, "pending": pending, "claims": claims}))

func run_matrix() -> void:
	var checkpoint := OS.get_environment("M523_MATRIX_CHECKPOINT")
	var phase := OS.get_environment("M523_MATRIX_PHASE")
	if checkpoint not in STEPS: _fail("unknown checkpoint", 2); return
	var base := "user://m523_matrix_" + str(OS.get_environment("M523_MATRIX_STORE_KEY") if not OS.get_environment("M523_MATRIX_STORE_KEY").is_empty() else checkpoint)
	var repo = Repo.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	var drafts = Drafts.new(base.path_join("drafts"))
	# Test-only runtime resolution, recorded in the independent checkpoint marker.
	OS.set_environment("M523_MATRIX_DRAFT_DIR", ProjectSettings.globalize_path(drafts.directory))
	var journal = CheckpointJournal.new(base.path_join("operations")) if phase in ["kill", "recovery_kill"] else Journal.new(base.path_join("operations"))
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.").project)
	candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
	var target_id := ""
	var existing_id := ""
	var expected_revision := 0
	if phase == "kill" and checkpoint == "old_habitat_detached":
		# Seed an approved old placement without the journaled path. Its event
		# and earlier revisions are part of the expected, preserved history.
		var setup: Main = load("res://scenes/main.tscn").instantiate() as Main
		setup.repo = repo
		setup.imagination_draft_store = drafts
		setup.approval_journal = Journal.new(base.path_join("operations"))
		root.add_child(setup)
		await process_frame
		var seeded: Dictionary = setup._approve_imagination_creature(candidate, "", "", 0)
		if not seeded.get("error", "").is_empty(): _fail("move fixture failed: " + str(seeded.error), 3); return
		existing_id = str(seeded.creature_id)
		var typed: Dictionary = Catalog.load_creature(existing_id)
		candidate = typed.blueprint.duplicate(true)
		expected_revision = int(typed.revision)
		var new_habitat: Dictionary = repo.environments.save(EnvironmentData.fresh("Move destination"), 0)
		if not new_habitat.get("error", "").is_empty(): _fail("new habitat failed", 3); return
		for row in repo.list_environments():
			if str(row.id) != str(seeded.habitat_id): target_id = str(row.id)
		setup.queue_free()
		await process_frame
	if phase == "kill":
		var draft: Dictionary = drafts.save_draft(DRAFT_ID, candidate, "MIRA aquatic", 0, existing_id, expected_revision if not existing_id.is_empty() else -1)
		if not draft.get("error", "").is_empty(): _fail("draft seed failed: " + str(draft.error), 3); return
	var app: Main = load("res://scenes/main.tscn").instantiate() as Main
	app.repo = repo
	app.imagination_draft_store = drafts
	app.approval_journal = journal
	if checkpoint == "old_habitat_detached" and phase == "inspect":
		_claim_observation(journal, base, "before_main")
	root.add_child(app)
	await process_frame
	if phase == "kill":
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var unexpected: Dictionary = app._approve_studio_creature(candidate, target_id, existing_id, expected_revision, studio)
		if checkpoint == "outbox_acknowledged":
			# Approval returns before asynchronous Python acknowledgement.
			for i in range(600): await process_frame
		_fail("checkpoint never killed live owner: " + str(unexpected), 4)
		return
	if phase == "inspect":
		# Headless TCG frames run unthrottled: 600 frames may elapse before an
		# authenticated local RPC finishes. Use a bounded wall-clock wait, never
		# treat SYNC_PENDING as a completed/acknowledged approval.
		var deadline := Time.get_ticks_msec() + 45000
		while Time.get_ticks_msec() < deadline:
			if journal.load_intent(DRAFT_ID, 1).get("state", "") == "COMPLETED": break
			await create_timer(0.1).timeout
		if checkpoint == "old_habitat_detached":
			_claim_observation(journal, base, "after_main")
		var intent: Dictionary = journal.load_intent(DRAFT_ID, 1)
		if not intent.get("error", "").is_empty(): _fail("unreadable intent: " + str(intent.error), 5); return
		var id := str(intent.creature_id)
		var plan: Dictionary = intent.plan
		var canonical: Dictionary = Catalog.load_creature(id)
		var forge: Dictionary = repo.load_creature(id)
		var life: Dictionary = repo.get_life_profile(id)
		var linked: Dictionary = drafts.load_latest(DRAFT_ID)
		var history: Dictionary = drafts.load_history(DRAFT_ID)
		var target: Dictionary = repo.environments.load_latest(str(plan.target_environment.id))
		var old: Dictionary = repo.environments.load_latest(str(plan.old_environment.id)) if not plan.old_environment.is_empty() else {}
		var outbox: Dictionary = app.creature_brain_client._read_outbox(app.creature_brain_client._outbox_path(id), id)
		var catalog: Dictionary = Catalog.load_catalog()
		var target_members: Array = target.get("environment", {}).get("placements", []).filter(func(p: Dictionary) -> bool: return str(p.creature_id) == id)
		var old_members: Array = old.get("environment", {}).get("placements", []).filter(func(p: Dictionary) -> bool: return str(p.creature_id) == id)
		var revisions := 2 if checkpoint == "old_habitat_detached" else 1
		var row := {"checkpoint": checkpoint, "recovery_error": app.approval_recovery_error,
			"connection_exists": FileAccess.file_exists("user://ai/connection.json"),
			"rpc_connected": app.creature_brain_client.is_connected_local(),
			"delivery_state": str(intent.get("delivery_state", "")),
			"creature_id": id, "operation_id": str(intent.operation_id),
			"event_id": str(intent.outbox_event_id), "journal_state": str(intent.state), "blueprint_sha256": str(intent.blueprint_sha256),
			"forge_revision": int(forge.get("revision", -1)), "typed_revision": int(canonical.get("revision", -1)),
			"life_revision": int(life.get("revision", -1)), "target_revision": int(target.get("revision", -1)),
			"target_members": target_members.size(), "old_members": old_members.size(),
			"old_revision": int(old.get("revision", -1)) if not old.is_empty() else 0,
			"catalog_members": catalog.get("creatures", []).filter(func(c: Dictionary) -> bool: return str(c.id) == id).size(),
			"linked_revision": int(linked.get("revision", -1)), "linked_id": str(linked.get("snapshot", {}).get("approved_creature_id", "")),
			"draft_history_revisions": history.get("history", []).map(func(row: Dictionary) -> int: return int(row.revision)),
			"outbox_pending": outbox.get("events", []).size(), "forge_count": repo.list_creatures().size()}
		print("M523 MATRIX ROW: " + JSON.stringify(row))
		if row.recovery_error != "" or canonical.get("error", "") != "" or forge.get("error", "") != "" or life.get("error", "") != "" or target.get("error", "") != "" or linked.get("error", "") != "" or outbox.has("error") or catalog.get("error", "") != "" or row.journal_state != "COMPLETED" or row.forge_count != 1 or row.forge_revision != revisions or row.typed_revision != revisions or row.life_revision != revisions or row.target_revision != (2 if checkpoint == "old_habitat_detached" else 1) or row.target_members != 1 or row.old_members != 0 or row.catalog_members != 1 or row.linked_revision != 2 or row.linked_id != id or row.draft_history_revisions != [1, 2] or row.outbox_pending != 0 or row.blueprint_sha256 != str(intent.blueprint_json).sha256_text() or not JSON.stringify(canonical.blueprint) == JSON.stringify(intent.blueprint):
			_fail("reconciled stores do not match intent or revisions", 6); return
		if checkpoint == "old_habitat_detached" and row.old_revision != 2: _fail("old placement not detached safely", 6); return
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var retry: Dictionary = app._approve_studio_creature(candidate, str(plan.target_environment.id), id if revisions == 2 else "", revisions - 1, studio)
		if retry.get("error", "") != "" or str(retry.creature_id) != id: _fail("approval retry changed identity: " + str(retry), 7); return
		return
	_fail("unknown phase", 8)
