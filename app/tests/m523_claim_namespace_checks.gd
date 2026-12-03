extends SceneTree
## Isolated claim-kind invariants. No approval operation IDs are changed.
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
var failed := 0
var passed := 0

class UnknownJournal extends Journal:
	func _owner_status(_owner: Dictionary) -> String:
		return "unknown"

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("CLAIM NAMESPACE FAILED: " + label)

func _write_owner(path: String, value: String) -> void:
	var file := FileAccess.open(path.path_join("owner.json"), FileAccess.WRITE)
	if file != null:
		file.store_string(value)
		file.close()

func _initialize() -> void:
	var base := "user://m523_claim_kind_" + Blueprint.uuid()
	var journal = Journal.new(base)
	var creature := Blueprint.uuid()
	check(journal.claim_creature(creature).is_empty(), "live creature claim acquired")
	var path := journal._claim_path(creature, 0, "creature")
	check(DirAccess.open(path) != null and journal.list_pending().is_empty(), "live owner is not a missing-intent warning")
	check(journal.list_pending().is_empty(), "repeated read-only pending inspection is stable")
	var unknown = UnknownJournal.new(base)
	check(unknown.list_pending().any(func(row: Dictionary) -> bool: return str(row.get("key", "")).ends_with(".creature.claim") and str(row.get("error", "")).contains("cannot be verified")) and not unknown.claim_creature(creature).is_empty(), "unknown owner identity cannot be reclaimed")
	check(journal.release_creature_claim(creature).is_empty() and DirAccess.open(path) == null and journal.list_pending().is_empty(), "completed creature lock is released without orphan warning")
	var released := false
	for name in DirAccess.open(base).get_directories():
		if name.begins_with(journal._key(creature, 0) + ".creature.claim.released."):
			released = FileAccess.file_exists(base.path_join(name).path_join("owner.json"))
	check(released, "released ownership evidence remains archived")
	var stale_id := Blueprint.uuid()
	check(journal.claim_creature(stale_id).is_empty(), "stale fixture owner acquired")
	var stale_path := journal._claim_path(stale_id, 0, "creature")
	var owner: Dictionary = journal._owner_record(stale_path)
	owner.pid = 99999999
	owner.process_start_ticks = Blueprint.uuid() + ":1"
	_write_owner(stale_path, JSON.stringify(owner))
	check(journal.list_pending().is_empty() and Journal.new(base).claim_creature(stale_id).is_empty(), "verified stale creature owner reclaimed without false warning")
	var archived := false
	for name in DirAccess.open(base).get_directories():
		if name.begins_with(journal._key(stale_id, 0) + ".creature.claim.stale."):
			archived = FileAccess.file_exists(base.path_join(name).path_join("owner.json"))
	check(archived, "stale owner evidence survives verified reclamation")
	var invalid := Blueprint.uuid()
	check(journal.claim_creature(invalid).is_empty(), "malformed fixture acquired")
	var invalid_path := journal._claim_path(invalid, 0, "creature")
	_write_owner(invalid_path, "{}")
	check(journal.list_pending().any(func(row: Dictionary) -> bool: return str(row.get("key", "")).contains(invalid) and str(row.get("error", "")).contains("invalid")) and not Journal.new(base).claim_creature(invalid).is_empty(), "malformed owner remains repair-required")
	var orphan := Blueprint.uuid()
	var orphan_name := journal._key(orphan, 1) + ".claim"
	DirAccess.make_dir_absolute(ProjectSettings.globalize_path(base.path_join(orphan_name)))
	check(journal.list_pending().any(func(row: Dictionary) -> bool: return row.get("key", "") == orphan_name and row.get("state", "") == "REPAIR_REQUIRED"), "genuine orphan draft operation is still reported")
	var legacy := Blueprint.uuid()
	var legacy_name := journal._key(legacy, 0) + ".claim"
	DirAccess.make_dir_absolute(ProjectSettings.globalize_path(base.path_join(legacy_name)))
	check(journal.list_pending().any(func(row: Dictionary) -> bool: return row.get("key", "") == legacy_name) and not journal.claim_creature(legacy).is_empty(), "ambiguous legacy revision-zero claim blocks new namespace")
	var guard := journal._claim_path(Blueprint.uuid(), 0, "creature")
	DirAccess.make_dir_absolute(guard + ".reclaim")
	check(journal.list_pending().any(func(row: Dictionary) -> bool: return str(row.get("key", "")).ends_with(".reclaim")), "interrupted reclaimer remains visible")
	print("M523 CLAIM NAMESPACE: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)
