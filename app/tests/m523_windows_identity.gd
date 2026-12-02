extends SceneTree
const Journal = preload("res://scripts/creature/approval_journal.gd")
const DRAFT := "8889560e-9749-4c81-b2bf-aa8192c829c5"

class Simulated extends Journal:
	var identities: Dictionary = {}
	func _windows_probe(pid: int) -> Dictionary:
		return identities.get(pid, {"status": "unknown", "identity": ""})
	func _current_identity() -> String:
		return "windows-start:100"
	func _owner_status(owner: Dictionary) -> String:
		var observed: Dictionary = _windows_probe(int(owner.get("pid", 0)))
		if str(owner.get("process_start_ticks", "")).is_empty() or observed.status == "unknown": return "unknown"
		if observed.status == "dead": return "stale"
		return "live" if observed.identity == owner.process_start_ticks else "stale"

func _initialize() -> void:
	var journal := Simulated.new("user://m523_windows_simulated_" + str(OS.get_process_id()))
	var pid := OS.get_process_id()
	journal.identities[pid] = {"status": "alive", "identity": "windows-start:100"}
	if not journal.claim(DRAFT, 1).is_empty(): _fail("initial claim"); return
	var path := ProjectSettings.globalize_path(journal.directory.path_join(journal._key(DRAFT, 1) + ".claim"))
	var original := journal._owner_record(path)
	if not journal._is_mine(path, original): _fail("token/creation identity"); return
	journal.identities[pid] = {"status": "alive", "identity": "windows-start:200"}
	if journal._is_mine(path, original) or journal._release_claim(DRAFT, 1).is_empty(): _fail("reused PID released old claim"); return
	# Refuse a PID-only owner and a failed probe; neither establishes death.
	journal.identities[pid] = {"status": "unknown", "identity": ""}
	if journal.claim(DRAFT, 1).is_empty(): _fail("unknown identity reclaimed"); return
	journal.identities[pid] = {"status": "alive", "identity": "windows-start:100"}
	if not journal._release_claim(DRAFT, 1).is_empty(): _fail("original owner cannot release"); return
	print("M523 WINDOWS SIMULATION: PID reuse, unknown identity, token and release passed")
	quit(0)

func _fail(reason: String) -> void:
	push_error(reason)
	quit(2)
