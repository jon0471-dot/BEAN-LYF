extends SceneTree
## Independent-controller SIGKILL probe of the journaled Forge boundary.
const Main = preload("res://scripts/main.gd")
const Repo = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const DRAFT_ID := "c2fa395d-c57a-4d03-bb12-014a221b413c"

class KillAfterForge extends Repo:
	func save_creature(bp: Dictionary, expected_revision: int) -> Dictionary:
		var result: Dictionary = super.save_creature(bp, expected_revision)
		if result.get("error", "").is_empty():
			var marker := FileAccess.open(OS.get_environment("M523_RECOVERY_MARKER"), FileAccess.WRITE)
			if marker != null:
				marker.store_string(JSON.stringify({"checkpoint": "forge_snapshot", "creature_id": str(bp.id), "revision": int(result.revision)}))
				marker.flush()
				marker.close()
			OS.delay_msec(30000) # controller must kill the owner; no exception/compensation
		return result

func _initialize() -> void:
	await run_probe()
	quit(0)

func run_probe() -> void:
	var phase := OS.get_environment("M523_RECOVERY_PHASE")
	var base := "user://m523_recovery_probe"
	var repo = KillAfterForge.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets")) if phase == "kill" else Repo.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	var drafts = Drafts.new(base.path_join("drafts"))
	var journal = Journal.new(base.path_join("operations"))
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.").project)
	candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
	if phase == "kill":
		var draft: Dictionary = drafts.save_draft(DRAFT_ID, candidate, "MIRA aquatic", 0)
		if not draft.get("error", "").is_empty():
			push_error("Could not seed disposable draft: " + str(draft.error)); quit(2); return
	var app: Main = load("res://scenes/main.tscn").instantiate() as Main
	app.repo = repo
	app.imagination_draft_store = drafts
	app.approval_journal = journal
	root.add_child(app)
	await process_frame
	if phase == "kill":
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var unexpected: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
		push_error("Owner escaped Forge SIGKILL checkpoint: " + str(unexpected)); quit(3); return
	if phase == "inspect":
		# Reconciliation happens in Main._ready before pages are constructed.
		for i in range(600):
			await process_frame
			if journal.load_intent(DRAFT_ID, 1).get("state", "") == "COMPLETED": break
		var ids := app.repo.list_creatures()
		if ids.size() != 1:
			push_error("Expected exactly one Forge identity; got " + str(ids.size())); quit(4); return
		var id := str(ids[0].id)
		var intent: Dictionary = journal.load_intent(DRAFT_ID, 1)
		var canonical: Dictionary = Catalog.load_creature(id)
		var life: Dictionary = repo.get_life_profile(id)
		var linked: Dictionary = drafts.load_latest(DRAFT_ID)
		var habitats := repo.list_environments()
		var environment: Dictionary = repo.environments.load_latest(str(habitats[0].id)) if habitats.size() == 1 else {"error": "habitat count incorrect"}
		var outbox: Dictionary = app.creature_brain_client._read_outbox(app.creature_brain_client._outbox_path(id), id)
		var row := {"phase": "after_reconciliation", "creature_id": id, "forge_revision": int(ids[0].revision),
			"typed_revision": int(canonical.get("revision", -1)), "life_revision": int(life.get("revision", -1)),
			"habitat_revision": int(environment.get("revision", -1)), "habitat_count": habitats.size(),
			"placement_count": environment.get("environment", {}).get("placements", []).size(),
			"linked_revision": int(linked.get("revision", -1)), "linked_id": str(linked.get("snapshot", {}).get("approved_creature_id", "")),
			"operation_id": str(intent.get("operation_id", "")), "event_id": str(intent.get("outbox_event_id", "")),
			"journal_state": str(intent.get("state", "")), "outbox_pending": outbox.get("events", []).size()}
		print("M523 RECOVERY PROBE: " + JSON.stringify(row))
		if canonical.get("error", "") != "" or life.get("error", "") != "" or environment.get("error", "") != "" or linked.get("error", "") != "" or intent.get("error", "") != "" or outbox.has("error") or not Blueprint.valid_id(id) or row.forge_revision != 1 or row.typed_revision != 1 or row.life_revision != 1 or row.habitat_revision != 1 or row.placement_count != 1 or str(environment.environment.placements[0].creature_id) != id or row.linked_revision != 2 or row.linked_id != id:
			push_error("Journal replay failed to converge; preserve stores"); quit(5); return
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var retry: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
		if retry.get("error", "") != "" or str(retry.creature_id) != id:
			push_error("Approval retry changed identity: " + str(retry)); quit(6); return
		return
	push_error("Unknown recovery probe phase"); quit(7)
