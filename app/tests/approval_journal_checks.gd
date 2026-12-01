extends SceneTree
## Disposable approval-intent integrity, uniqueness and step-marker checks.
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
var passed := 0
var failed := 0

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func _initialize() -> void:
	var directory := "user://m523_journal_checks_" + Blueprint.uuid()
	var journal = Journal.new(directory)
	var draft_id := Blueprint.uuid()
	var candidate: Dictionary = TypedBlueprint.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four eyes.").project)
	candidate.id = Blueprint.uuid()
	var plan := {"forge_blueprint": {}, "profile": {}, "target_environment": {}, "old_environment": {}, "draft_prompt": "MIRA"}
	var prepared: Dictionary = journal.prepare(draft_id, 2, str(candidate.id), candidate, plan)
	check(prepared.get("error", "").is_empty() and str(prepared.operation_id) != "" and prepared.blueprint_sha256 == str(prepared.blueprint_json).sha256_text(), "approval intent stores a verified immutable blueprint and operation ID before side effects")
	var duplicate: Dictionary = journal.prepare(draft_id, 2, str(candidate.id), candidate, plan)
	check(duplicate.get("error", "").is_empty() and duplicate.operation_id == prepared.operation_id, "same draft revision retains exactly one operation ID")
	var marked: Dictionary = journal.mark(prepared, "forge_snapshot")
	var replay: Dictionary = journal.mark(marked, "forge_snapshot")
	check(replay.get("error", "").is_empty() and replay.steps == ["forge_snapshot"], "replaying an already-written marker does not duplicate step history")
	check(journal.list_pending().size() == 1, "unfinished approval remains discoverable on a fresh journal object")
	var loaded: Dictionary = Journal.new(directory).load_intent(draft_id, 2)
	check(loaded.get("error", "").is_empty() and loaded.creature_id == str(candidate.id) and loaded.operation_id == prepared.operation_id, "immutable intent and ID survive journal reload")
	var done: Dictionary = journal.mark(replay, "studio_draft_link", "COMPLETED")
	check(done.get("error", "").is_empty() and journal.list_pending().is_empty(), "completed approval is no longer pending but remains durably readable")
	var saved := FileAccess.open(directory.path_join(journal._key(draft_id, 2) + ".json"), FileAccess.READ)
	var tampered: Dictionary = JSON.parse_string(saved.get_as_text())
	tampered.plan.draft_prompt = "TAMPERED"
	var write_plan := FileAccess.open(directory.path_join(journal._key(draft_id, 2) + ".json"), FileAccess.WRITE)
	write_plan.store_string(JSON.stringify(tampered))
	write_plan.close()
	check(journal.load_intent(draft_id, 2).get("error", "").contains("plan snapshot"), "tampered immutable plan cannot be replayed")
	tampered.blueprint_sha256 = "bad"
	var write := FileAccess.open(directory.path_join(journal._key(draft_id, 2) + ".json"), FileAccess.WRITE)
	write.store_string(JSON.stringify(tampered))
	write.close()
	check(not journal.load_intent(draft_id, 2).get("error", "").is_empty() and journal.list_pending().size() == 1, "malformed approval snapshot is preserved and reported instead of trusted")
	print("M5.2.3 APPROVAL JOURNAL: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)
