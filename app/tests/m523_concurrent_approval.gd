extends SceneTree
## Full owner approval race against the same disposable draft/revision.
const Main = preload("res://scripts/main.gd")
const Repo = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const DRAFT_ID := "06b70952-6248-469e-b2cc-496a927f7fb8"

func _initialize() -> void:
	await run_test()
	quit(0)

func run_test() -> void:
	var phase := OS.get_environment("M523_CONCURRENT_PHASE")
	var base := "user://m523_concurrent_approval"
	var drafts = Drafts.new(base.path_join("drafts"))
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.").project)
	candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
	if phase == "seed":
		var saved: Dictionary = drafts.save_draft(DRAFT_ID, candidate, "MIRA aquatic", 0)
		if saved.get("error", "") != "": push_error("Draft seed failed: " + str(saved.error)); quit(2)
		return
	var app: Main = load("res://scenes/main.tscn").instantiate() as Main
	app.repo = Repo.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	app.imagination_draft_store = drafts
	app.approval_journal = Journal.new(base.path_join("operations"))
	root.add_child(app)
	await process_frame
	if phase == "race":
		var ready := FileAccess.open(OS.get_environment("M523_CONCURRENT_READY"), FileAccess.WRITE)
		if ready == null: push_error("Cannot signal ready"); quit(3); return
		ready.store_string(str(OS.get_process_id()))
		ready.flush()
		ready.close()
		var barrier := OS.get_environment("M523_CONCURRENT_BARRIER")
		for i in range(2000):
			if FileAccess.file_exists(barrier): break
			OS.delay_msec(5)
		if not FileAccess.file_exists(barrier): push_error("Controller barrier never released"); quit(3); return
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var result: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
		print("M523 CONCURRENT ATTEMPT: " + JSON.stringify({"pid": OS.get_process_id(), "result": result}))
		for i in range(240): await process_frame
		return
	if phase == "inspect":
		for i in range(600):
			await process_frame
			if app.approval_journal.load_intent(DRAFT_ID, 1).get("state", "") == "COMPLETED": break
		var intent: Dictionary = app.approval_journal.load_intent(DRAFT_ID, 1)
		var ids := app.repo.list_creatures()
		var catalog: Dictionary = Catalog.load_catalog()
		var linked: Dictionary = drafts.load_latest(DRAFT_ID)
		var id := str(intent.get("creature_id", ""))
		var canonical: Dictionary = Catalog.load_creature(id)
		var life: Dictionary = app.repo.get_life_profile(id)
		var placements := 0
		for row in app.repo.list_environments():
			var env: Dictionary = app.repo.environments.load_latest(str(row.id))
			for placement in env.environment.placements:
				if str(placement.creature_id) == id: placements += 1
		var row := {"operation_id": str(intent.get("operation_id", "")), "creature_id": id,
			"event_id": str(intent.get("outbox_event_id", "")), "state": str(intent.get("state", "")),
			"forge_count": ids.size(), "forge_revision": int(ids[0].revision) if ids.size() == 1 else -1,
			"catalog_count": catalog.get("creatures", []).size(), "typed_revision": int(canonical.get("revision", -1)),
			"life_revision": int(life.get("revision", -1)), "placements": placements,
			"linked_id": str(linked.get("snapshot", {}).get("approved_creature_id", "")),
			"linked_revision": int(linked.get("revision", -1))}
		print("M523 CONCURRENT RESULT: " + JSON.stringify(row))
		if intent.get("error", "") != "" or canonical.get("error", "") != "" or life.get("error", "") != "" or row.state != "COMPLETED" or row.forge_count != 1 or row.forge_revision != 1 or row.catalog_count != 1 or row.typed_revision != 1 or row.life_revision != 1 or row.placements != 1 or row.linked_revision != 2 or row.linked_id != id:
			push_error("Cross-process approval diverged or duplicated"); quit(4)
		return
	push_error("Unknown concurrency phase"); quit(5)
