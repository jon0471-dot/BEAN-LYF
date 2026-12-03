extends SceneTree
## Claim acquisition/reclamation boundaries; controller sends real SIGKILL.
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const DRAFT_ID := "8889560e-9749-4c81-b2bf-aa8192c829c5"
const CREATURE_ID := "c126a154-6f12-451a-88a1-49984d5d5b3d"

class ProbeJournal extends Journal:
	func _claim_checkpoint(stage: String, path: String) -> void:
		if stage != OS.get_environment("M523_CLAIM_CHECKPOINT"): return
		var existing: Dictionary = load_intent(DRAFT_ID, 1)
		var marker := FileAccess.open(OS.get_environment("M523_CLAIM_MARKER"), FileAccess.WRITE)
		if marker == null: return
		marker.store_string(JSON.stringify({"checkpoint": stage, "path": path, "operation_id": str(existing.get("operation_id", "")),
			"blueprint_sha256": str(existing.get("blueprint_sha256", "")), "pid": OS.get_process_id()}))
		marker.flush()
		marker.close()
		OS.delay_msec(30000)

func _initialize() -> void:
	run_check()
	quit(0)

func fail(message: String) -> void:
	push_error("CLAIM PROBE ERROR: " + message)
	quit(2)

func run_check() -> void:
	var phase := OS.get_environment("M523_CLAIM_PHASE")
	var checkpoint := OS.get_environment("M523_CLAIM_CHECKPOINT")
	var base := "user://m523_claim_" + checkpoint
	var journal = ProbeJournal.new(base) if phase == "kill" else Journal.new(base)
	var creature_lock := OS.get_environment("M523_CLAIM_KIND") == "creature"
	if creature_lock:
		if phase == "seed":
			if not journal.claim_creature(CREATURE_ID).is_empty(): fail("creature seed claim failed")
			return
		if phase in ["hold", "contend", "race"]:
			if phase == "race":
				var ready := FileAccess.open(OS.get_environment("M523_CLAIM_READY"), FileAccess.WRITE)
				ready.store_string(str(OS.get_process_id()))
				ready.close()
				for i in range(2000):
					if FileAccess.file_exists(OS.get_environment("M523_CLAIM_BARRIER")): break
					OS.delay_msec(5)
			var claimed := journal.claim_creature(CREATURE_ID)
			print("M523 CLAIM CONTENDER: " + JSON.stringify({"pid": OS.get_process_id(), "error": claimed}))
			if phase == "hold" and claimed.is_empty():
				var marker := FileAccess.open(OS.get_environment("M523_CLAIM_MARKER"), FileAccess.WRITE)
				marker.store_string(JSON.stringify({"pid": OS.get_process_id(), "checkpoint": "creature_live_owner"}))
				marker.close()
				OS.delay_msec(30000)
			elif phase == "race" and claimed.is_empty(): OS.delay_msec(2000)
			return
		if phase == "inspect":
			var claimed := journal.claim_creature(CREATURE_ID)
			if not claimed.is_empty(): fail("creature claim cannot recover: " + claimed); return
			if not journal.release_creature_claim(CREATURE_ID).is_empty(): fail("creature claim cannot retire"); return
			var row := {"state": "COMPLETED", "pending_count": journal.list_pending().size(),
				"claim_present": DirAccess.open(journal._claim_path(CREATURE_ID, 0, "creature")) != null}
			print("M523 CLAIM ROW: " + JSON.stringify(row))
			if row.pending_count != 0 or row.claim_present: fail("creature namespace claim not retired")
			return
		fail("unknown creature claim phase")
		return
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four eyes.").project)
	candidate.id = Blueprint.uuid()
	if phase == "seed":
		var seeded: Dictionary = journal.prepare(DRAFT_ID, 1, str(candidate.id), candidate, {"source_revision": 0})
		if seeded.get("error", "") != "": fail("seed failed: " + str(seeded.error))
		return
	if phase == "kill":
		if checkpoint in ["owner_metadata_committed", "claim_published"]:
			var pending: Dictionary = journal.prepare(DRAFT_ID, 1, str(candidate.id), candidate, {"source_revision": 0})
			fail("initial claim boundary not killed: " + str(pending)); return
		var acquired: String = journal.claim(DRAFT_ID, 1)
		if not acquired.is_empty(): fail("stale claim could not be reclaimed: " + acquired); return
		if checkpoint == "claim_retired":
			var entry: Dictionary = journal.load_intent(DRAFT_ID, 1)
			journal.mark(entry, "test_reconciled", "COMPLETED")
		fail("reclaim boundary not killed"); return
	if phase == "hold":
		var held: String = journal.claim(DRAFT_ID, 1)
		if not held.is_empty(): fail("live owner could not claim: " + held); return
		var hold_marker := FileAccess.open(OS.get_environment("M523_CLAIM_MARKER"), FileAccess.WRITE)
		hold_marker.store_string(JSON.stringify({"pid": OS.get_process_id(), "checkpoint": "live_owner"}))
		hold_marker.flush()
		hold_marker.close()
		OS.delay_msec(30000)
		return
	if phase in ["contend", "race"]:
		if phase == "race":
			var ready := FileAccess.open(OS.get_environment("M523_CLAIM_READY"), FileAccess.WRITE)
			ready.store_string(str(OS.get_process_id()))
			ready.flush()
			ready.close()
			for i in range(2000):
				if FileAccess.file_exists(OS.get_environment("M523_CLAIM_BARRIER")): break
				OS.delay_msec(5)
		var claimed: String = journal.claim(DRAFT_ID, 1)
		print("M523 CLAIM CONTENDER: " + JSON.stringify({"pid": OS.get_process_id(), "error": claimed}))
		if claimed.is_empty(): OS.delay_msec(2000)
		return
	if phase == "inspect":
		var entry: Dictionary = journal.load_intent(DRAFT_ID, 1)
		if entry.get("error", "") == "Approval intent not found.":
			entry = journal.prepare(DRAFT_ID, 1, str(candidate.id), candidate, {"source_revision": 0})
		if entry.get("error", "") != "": fail("claim/intent cannot be recovered: " + str(entry.error)); return
		if str(entry.get("state", "")) != "COMPLETED":
			var claim_error: String = journal.claim(DRAFT_ID, 1)
			if not claim_error.is_empty(): fail("reclaimer blocked original operation: " + claim_error); return
			entry = journal.mark(entry, "test_reconciled", "COMPLETED")
		if entry.get("error", "") != "": fail("recovered intent cannot complete: " + str(entry.error)); return
		var claim_path := base.path_join(journal._key(DRAFT_ID, 1) + ".claim")
		var row := {"checkpoint": checkpoint, "operation_id": str(entry.operation_id),
			"blueprint_sha256": str(entry.blueprint_sha256), "state": str(entry.state),
			"claim_present": DirAccess.open(claim_path) != null, "pending_count": journal.list_pending().size()}
		print("M523 CLAIM ROW: " + JSON.stringify(row))
		if row.claim_present or row.state != "COMPLETED" or row.pending_count != 0:
			fail("reclaimed claim still blocks completed operation")
		return
	fail("unknown claim probe phase")
