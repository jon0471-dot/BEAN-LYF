extends SceneTree
## Separate processes submit separate drafts from the SAME canonical revision.
const Main = preload("res://scripts/main.gd")
const Repo = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const A := "d8c2c482-2684-45a3-ac24-72191f4a87a1"
const B := "d8c2c482-2684-45a3-ac24-72191f4a87a2"
const RESOLVED := "d8c2c482-2684-45a3-ac24-72191f4a87a3"

func _initialize() -> void:
	await run_test()
	quit(0)

func fail(message: String) -> void:
	push_error("CROSS DRAFT ERROR: " + message)
	quit(2)

func run_test() -> void:
	var phase := OS.get_environment("M523_CROSS_PHASE")
	var base := "user://m523_cross_draft"
	var drafts = Drafts.new(base.path_join("drafts"))
	var journal = Journal.new(base.path_join("operations"))
	var repo = Repo.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	var app: Main = load("res://scenes/main.tscn").instantiate() as Main
	app.repo = repo
	app.imagination_draft_store = drafts
	app.approval_journal = journal
	root.add_child(app)
	await process_frame
	if phase == "seed":
		var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.").project)
		candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
		var created: Dictionary = app._approve_imagination_creature(candidate, "", "", 0)
		if created.get("error", "") != "": fail("seed approval: " + str(created.error)); return
		var saved: Dictionary = Catalog.load_creature(str(created.creature_id))
		for draft_id in [A, B]:
			var variant: Dictionary = saved.blueprint.duplicate(true)
			variant.personality.temperament = "first draft" if draft_id == A else "second draft"
			var result: Dictionary = drafts.save_draft(draft_id, variant, "edit", 0, str(created.creature_id), int(saved.revision))
			if result.get("error", "") != "": fail("seed draft: " + str(result.error)); return
		print("CROSS DRAFT SEED: " + JSON.stringify({"creature_id": str(created.creature_id), "revision": int(saved.revision)}))
		return
	if phase == "race":
		var ready := FileAccess.open(OS.get_environment("M523_CROSS_READY"), FileAccess.WRITE)
		if ready == null: fail("ready file"); return
		ready.store_string(str(OS.get_process_id()))
		ready.flush()
		ready.close()
		var barrier := OS.get_environment("M523_CROSS_BARRIER")
		for i in range(2000):
			if FileAccess.file_exists(barrier): break
			OS.delay_msec(5)
		if not FileAccess.file_exists(barrier): fail("barrier timeout"); return
		var draft_id := OS.get_environment("M523_CROSS_DRAFT")
		var draft: Dictionary = drafts.load_latest(draft_id)
		var studio = app.pages["imagination"]
		studio.draft_id = draft_id
		studio.draft_revision = int(draft.revision)
		studio.draft_prompt = "edit"
		var existing_id := str(draft.snapshot.approved_creature_id)
		var result: Dictionary = app._approve_studio_creature(draft.snapshot.blueprint, "", existing_id, int(draft.snapshot.base_creature_revision), studio)
		print("CROSS DRAFT ATTEMPT: " + JSON.stringify({"draft_id": draft_id, "pid": OS.get_process_id(), "result": result}))
		for i in range(240): await process_frame
		return
	if phase == "resolve":
		var a_intent: Dictionary = journal.load_intent(A, 1)
		var losing_id := A if str(a_intent.get("state", "")) == "REPAIR_REQUIRED" else B
		var losing: Dictionary = drafts.load_latest(losing_id)
		var original_revision := int(losing.revision)
		var creature_id := str(losing.snapshot.approved_creature_id)
		var canonical: Dictionary = Catalog.load_creature(creature_id)
		if canonical.get("error", "") != "" or int(canonical.revision) != 2: fail("winner is not r2 before explicit resolution"); return
		var stale_studio = app.pages["imagination"]
		stale_studio.draft_id = losing_id
		stale_studio.draft_revision = int(losing.revision)
		stale_studio.draft_prompt = "edit"
		var stale: Dictionary = app._approve_studio_creature(losing.snapshot.blueprint, "", creature_id, int(losing.snapshot.base_creature_revision), stale_studio)
		if not str(stale.get("error", "")).contains("conflict") or int(Catalog.load_creature(creature_id).revision) != 2:
			fail("stale draft replay did not preserve the winning revision: " + str(stale)); return
		var rebased: Dictionary = losing.snapshot.blueprint.duplicate(true)
		rebased.id = creature_id
		var saved: Dictionary = drafts.save_draft(RESOLVED, rebased, "explicit conflict resolution", 0, creature_id, 2)
		if saved.get("error", "") != "": fail("resolved draft cannot be saved: " + str(saved.error)); return
		var studio = app.pages["imagination"]
		studio.draft_id = RESOLVED
		studio.draft_revision = int(saved.revision)
		studio.draft_prompt = "explicit conflict resolution"
		print("CROSS DRAFT PRE-RESOLUTION: " + JSON.stringify(journal.list_pending().map(func(row: Dictionary) -> Dictionary: return {"operation_id": row.get("operation_id", ""), "state": row.get("state", ""), "conflict": row.get("plan", {}).get("conflict", "")})))
		var approved: Dictionary = app._approve_studio_creature(rebased, "", creature_id, 2, studio)
		if approved.get("error", "") != "": fail("explicit resolution failed: " + str(approved.error)); return
		for i in range(600):
			await process_frame
			if journal.load_intent(RESOLVED, 1).get("state", "") == "COMPLETED": break
		var final: Dictionary = Catalog.load_creature(creature_id)
		var row := {"creature_id": creature_id, "revision": int(final.get("revision", -1)),
			"forge_revision": int(repo.load_creature(creature_id).get("revision", -1)),
			"life_revision": int(repo.get_life_profile(creature_id).get("revision", -1)),
			"losing_draft_revision": int(drafts.load_latest(losing_id).revision),
			"losing_operation_state": str(journal.load_intent(losing_id, 1).get("state", "")),
			"resolved_operation_state": str(journal.load_intent(RESOLVED, 1).get("state", "")),
			"new_base_revision": int(drafts.load_latest(RESOLVED).snapshot.base_creature_revision)}
		print("CROSS DRAFT RESOLVED: " + JSON.stringify(row))
		if row.revision != 3 or row.forge_revision != 3 or row.life_revision != 3 or row.losing_draft_revision != original_revision or row.losing_operation_state != "REPAIR_REQUIRED" or row.resolved_operation_state != "COMPLETED" or row.new_base_revision != 2:
			fail("explicitly rebased draft did not preserve losing draft and append one revision")
		return
	if phase == "inspect":
		for i in range(600): await process_frame
		var a: Dictionary = journal.load_intent(A, 1)
		var b: Dictionary = journal.load_intent(B, 1)
		var ids := repo.list_creatures()
		if ids.size() != 1: fail("not one identity"); return
		var creature_id := str(ids[0].id)
		var typed: Dictionary = Catalog.load_creature(creature_id)
		var life: Dictionary = repo.get_life_profile(creature_id)
		var a_draft: Dictionary = drafts.load_latest(A)
		var b_draft: Dictionary = drafts.load_latest(B)
		var states := [str(a.get("state", "NO_INTENT")), str(b.get("state", "NO_INTENT"))]
		var row := {"creature_id": creature_id, "forge_revision": int(ids[0].revision),
			"typed_revision": int(typed.get("revision", -1)), "life_revision": int(life.get("revision", -1)),
			"states": states, "draft_revisions": [int(a_draft.revision), int(b_draft.revision)],
			"base_revisions": [int(a_draft.snapshot.get("base_creature_revision", -1)), int(b_draft.snapshot.get("base_creature_revision", -1))],
			"approved_temperament": str(typed.get("blueprint", {}).get("personality", {}).get("temperament", ""))}
		print("CROSS DRAFT RESULT: " + JSON.stringify(row))
		if row.forge_revision != 2 or row.typed_revision != 2 or row.life_revision != 2 or states.count("COMPLETED") != 1 or states.count("REPAIR_REQUIRED") != 1 or row.draft_revisions.count(2) != 1 or row.draft_revisions.count(1) != 1 or row.base_revisions != [1, 1] or row.approved_temperament not in ["first draft", "second draft"]:
			fail("lost revision, duplicate or missing repair-required conflict")
		return
	fail("unknown phase")
