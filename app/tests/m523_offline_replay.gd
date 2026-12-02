extends SceneTree
## Real process restart with a journaled event while Python is unavailable.
const Main = preload("res://scripts/main.gd")
const Repo = preload("res://scripts/data/repository.gd")
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const DRAFT_ID := "9e5e5b17-3b47-4f5a-8db5-884bd1aa2c9d"

class KillAfterRemoteAck extends Main:
	func _record_approval_remote_ack(event: Dictionary, draft_id: String, draft_revision: int, stable_event_id: String) -> bool:
		var persisted: bool = super._record_approval_remote_ack(event, draft_id, draft_revision, stable_event_id)
		if persisted and str(event.get("event_id", "")) == stable_event_id:
			var marker := FileAccess.open(OS.get_environment("M523_OFFLINE_MARKER"), FileAccess.WRITE)
			if marker != null:
				marker.store_string(JSON.stringify({"checkpoint": "remote_ack_before_outbox_cleanup", "creature_id": str(event.creature_id), "event_id": stable_event_id, "sequence": int(event.sequence)}))
				marker.flush()
				marker.close()
			OS.delay_msec(30000) # independent controller must SIGKILL owner here
		return persisted

func _initialize() -> void:
	await run_test()
	quit(0)

func run_test() -> void:
	var phase := OS.get_environment("M523_OFFLINE_PHASE")
	var base := "user://m523_offline_replay"
	var drafts = Drafts.new(base.path_join("drafts"))
	var journal = Journal.new(base.path_join("operations"))
	var repo = Repo.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.").project)
	candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
	if phase == "offline":
		var seed: Dictionary = drafts.save_draft(DRAFT_ID, candidate, "MIRA aquatic", 0)
		if seed.get("error", "") != "": push_error("OFFLINE ERROR: seed " + str(seed.error)); quit(2); return
	var app: Main = KillAfterRemoteAck.new() if phase == "ack_kill" else load("res://scenes/main.tscn").instantiate() as Main
	app.repo = repo
	app.imagination_draft_store = drafts
	app.approval_journal = journal
	root.add_child(app)
	await process_frame
	if phase == "ack_kill":
		for i in range(600): await process_frame
		push_error("OFFLINE ERROR: remote-ack checkpoint was not killed")
		quit(7)
		return
	if phase == "offline":
		var studio = app.pages["imagination"]
		studio.draft_id = DRAFT_ID
		studio.draft_revision = 1
		studio.draft_prompt = "MIRA aquatic"
		var result: Dictionary = app._approve_studio_creature(candidate, "", "", 0, studio)
		if result.get("error", "") != "": push_error("OFFLINE ERROR: approval " + str(result.error)); quit(3); return
	for i in range(600):
		await process_frame
		if phase != "offline" and journal.load_intent(DRAFT_ID, 1).get("state", "") == "COMPLETED": break
	var entry: Dictionary = journal.load_intent(DRAFT_ID, 1)
	var id := str(entry.get("creature_id", ""))
	var outbox: Dictionary = app.creature_brain_client._read_outbox(app.creature_brain_client._outbox_path(id), id)
	var typed: Dictionary = Catalog.load_creature(id)
	var life: Dictionary = repo.get_life_profile(id)
	var draft: Dictionary = drafts.load_latest(DRAFT_ID)
	var row := {"phase": phase, "creature_id": id, "operation_id": str(entry.get("operation_id", "")),
		"event_id": str(entry.get("outbox_event_id", "")), "state": str(entry.get("state", "")),
		"delivery_state": str(entry.get("delivery_state", "")), "outbox_pending": outbox.get("events", []).size(),
		"typed_revision": int(typed.get("revision", -1)), "forge_revision": int(repo.load_creature(id).get("revision", -1)),
		"life_revision": int(life.get("revision", -1)), "draft_revision": int(draft.get("revision", -1)),
		"linked_id": str(draft.get("snapshot", {}).get("approved_creature_id", ""))}
	print("M523 OFFLINE ROW: " + JSON.stringify(row))
	if entry.get("error", "") != "" or outbox.has("error") or row.typed_revision != 1 or row.forge_revision != 1 or row.life_revision != 1 or row.draft_revision != 2 or row.linked_id != id or not entry.steps.has("outbox_enqueued"):
		push_error("OFFLINE ERROR: journal or canonical stores diverged"); quit(4); return
	if phase == "offline" and (row.state != "SYNC_PENDING" or row.outbox_pending != 1 or row.delivery_state not in ["DELIVERY_PENDING", "EVENT_COMMITTED"]):
		push_error("OFFLINE ERROR: pending event lost"); quit(5); return
	if phase != "offline" and (row.state != "COMPLETED" or row.outbox_pending != 0 or row.delivery_state != "ACKNOWLEDGED"):
		push_error("OFFLINE ERROR: reconnect/replay not acknowledged"); quit(6)
