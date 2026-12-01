extends SceneTree
## Isolated in-process integration smoke test, NOT a SIGKILL recovery test.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Main = preload("res://scripts/main.gd")
const Repository = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const Recovery = preload("res://scripts/creature/approval_recovery.gd")
var passed := 0
var failed := 0

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func _initialize() -> void:
	await run_all()
	print("M5.2.3 APPROVAL INTEGRATION SMOKE: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)

func run_all() -> void:
	var base := "user://m523_approval_smoke_" + Blueprint.uuid()
	var draft_id := Blueprint.uuid()
	var prompt := "MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality."
	var parsed: Dictionary = Spec.parse_prompt(prompt)
	var candidate: Dictionary = Typed.from_project(parsed.project)
	candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
	var drafts = Drafts.new(base.path_join("drafts"))
	var initial: Dictionary = drafts.save_draft(draft_id, candidate, prompt, 0)
	check(initial.get("error", "").is_empty(), "disposable owner draft exists before approval")
	if not initial.get("error", "").is_empty(): return
	var app: Main = load("res://scenes/main.tscn").instantiate() as Main
	app.repo = Repository.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	app.imagination_draft_store = drafts
	app.approval_journal = Journal.new(base.path_join("operations"))
	root.add_child(app)
	await process_frame
	var studio = app.pages["imagination"]
	studio.draft_id = draft_id
	studio.draft_revision = int(initial.revision)
	studio.draft_prompt = prompt
	var result: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
	check(result.get("error", "").is_empty(), "journaled owner approval creates a linked permanent creature: " + str(result.get("error", "")))
	if not result.get("error", "").is_empty(): return
	var id := str(result.creature_id)
	var entry: Dictionary = app.approval_journal.load_intent(draft_id, int(initial.revision))
	var typed: Dictionary = Catalog.load_creature(id)
	var forge: Dictionary = app.repo.load_creature(id)
	var life: Dictionary = app.repo.get_life_profile(id)
	var habitat: Dictionary = app.repo.environments.load_latest(str(result.habitat_id))
	var linked: Dictionary = drafts.load_latest(draft_id)
	check(entry.get("error", "").is_empty() and entry.steps.has("studio_draft_link") and entry.steps.has("outbox_enqueued"), "intent records replayed local durable boundaries")
	check(typed.get("error", "").is_empty() and int(typed.revision) == 1 and forge.get("error", "").is_empty() and int(forge.revision) == 1 and life.get("error", "").is_empty() and int(life.revision) == 1, "Forge, typed archive and Life Core converge at revision one")
	check(habitat.get("error", "").is_empty() and habitat.environment.placements.size() == 1 and str(habitat.environment.placements[0].creature_id) == id, "target habitat contains exactly one placement")
	check(linked.get("error", "").is_empty() and int(linked.revision) == int(initial.revision) + 1 and str(linked.snapshot.approved_creature_id) == id, "draft link has the approved identity")
	var retry: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
	check(retry.get("error", "").is_empty() and str(retry.creature_id) == id, "same approved draft revision retries the existing operation")
	check(int(Catalog.load_creature(id).revision) == 1 and int(app.repo.load_creature(id).revision) == 1 and int(app.repo.get_life_profile(id).revision) == 1, "retry does not append canonical, Forge or Life Core revisions")
	var replay: Dictionary = preload("res://scripts/creature/approval_recovery.gd").new(app, app.approval_journal).resume(entry)
	check(replay.get("error", "").is_empty() and int(app.repo.environments.load_latest(str(result.habitat_id)).revision) == 1, "repeat reconciliation does not append target habitat revisions")
	# Repair a missing derived index from the verified archive, never by
	# writing a second canonical revision or deleting the creature.
	var index_before: Dictionary = Catalog.load_catalog()
	var other_rows: Array = index_before.creatures.filter(func(row: Dictionary) -> bool: return str(row.id) != id)
	var index_file := FileAccess.open(Catalog.CATALOG + ".tmp", FileAccess.WRITE)
	index_file.store_string(JSON.stringify({"schema": 1, "creatures": other_rows}))
	index_file.flush()
	index_file.close()
	DirAccess.rename_absolute(ProjectSettings.globalize_path(Catalog.CATALOG + ".tmp"), ProjectSettings.globalize_path(Catalog.CATALOG))
	check(Catalog.ensure_index(id).is_empty() and int(Catalog.load_creature(id).revision) == 1 and Catalog.load_catalog().creatures.any(func(row: Dictionary) -> bool: return str(row.id) == id), "missing derived catalog index is rebuilt without a new typed revision")
	var new_draft_id := Blueprint.uuid()
	var approved: Dictionary = Catalog.load_creature(id)
	var baseline_plan: Dictionary = entry.plan.duplicate(true)
	baseline_plan.forge_revision = 1
	baseline_plan.typed_revision = 1
	baseline_plan.life_revision = 1
	baseline_plan.target_environment = EnvironmentData.fresh("Conflicting target")
	baseline_plan.target_environment.placements = [EnvironmentData.placement(id, 400.0, 300.0)]
	baseline_plan.target_revision = 0
	baseline_plan.old_environment = {}
	baseline_plan.old_revision = 0
	var conflict_draft: Dictionary = drafts.save_draft(new_draft_id, approved.blueprint, prompt, 0)
	var conflict_intent: Dictionary = app.approval_journal.prepare(new_draft_id, int(conflict_draft.revision), id, approved.blueprint, baseline_plan)
	var conflict_result: Dictionary = Recovery.new(app, app.approval_journal).resume(conflict_intent)
	var conflict_record: Dictionary = app.approval_journal.load_intent(new_draft_id, 1)
	check(not conflict_result.get("error", "").is_empty() and conflict_record.get("state", "") == "REPAIR_REQUIRED" and int(app.repo.load_creature(id).revision) == 1 and int(Catalog.load_creature(id).revision) == 1, "conflicting habitat references require repair before any permanent write")
	var stale_id := Blueprint.uuid()
	var stale_draft: Dictionary = drafts.save_draft(stale_id, approved.blueprint, prompt, 0)
	var safe_plan: Dictionary = baseline_plan.duplicate(true)
	safe_plan.profile.simulation.environment_id = str(safe_plan.target_environment.id)
	var stale_intent: Dictionary = app.approval_journal.prepare(stale_id, int(stale_draft.revision), id, approved.blueprint, safe_plan)
	drafts.save_draft(stale_id, approved.blueprint, prompt, 1)
	drafts.save_draft(stale_id, approved.blueprint, prompt, 2)
	var stale_result: Dictionary = Recovery.new(app, app.approval_journal).resume(stale_intent)
	check(not stale_result.get("error", "").is_empty() and app.approval_journal.load_intent(stale_id, 1).get("state", "") == "REPAIR_REQUIRED" and int(app.repo.load_creature(id).revision) == 1, "stale draft revision is preserved without appending a permanent revision")
	app.queue_free()
	await process_frame
	check(Catalog.delete_creature(id, true).is_empty(), "test removes only its own disposable canonical archive")
