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
	app.queue_free()
	await process_frame
	check(Catalog.delete_creature(id, true).is_empty(), "test removes only its own disposable canonical archive")
