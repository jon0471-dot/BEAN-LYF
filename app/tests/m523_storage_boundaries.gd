extends SceneTree
## Deterministic file staging faults, not physical write-cache loss or OS crash.
const Journal = preload("res://scripts/creature/approval_journal.gd")
const Client = preload("res://scripts/ai/creature_brain_client.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const ID := "fa14da22-660b-401f-b489-80f2684df4d2"

func _initialize() -> void:
	var base := "user://m523_storage_boundary_" + str(OS.get_process_id())
	var journal := Journal.new(base.path_join("operations"))
	var draft_id := Blueprint.uuid()
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four eyes.").project)
	candidate.id = ID
	var plan := {"forge_blueprint": {}, "profile": {}, "target_environment": {}, "old_environment": {}, "draft_prompt": "MIRA"}
	var prepared: Dictionary = journal.prepare(draft_id, 1, ID, candidate, plan)
	if not prepared.get("error", "").is_empty(): _fail("initial journal promotion: " + str(prepared.get("error", ""))); return
	var path := base.path_join("operations").path_join(journal._key(draft_id, 1) + ".json")
	var temp := FileAccess.open(path + ".tmp", FileAccess.WRITE)
	if temp == null: _fail("temporary file unavailable"); return
	temp.store_string("{\"revision\":2") # torn staging file, not a promoted record
	temp.flush()
	temp.close()
	if JSON.parse_string(FileAccess.get_file_as_string(path)).get("state") != "PREPARED":
		_fail("torn temporary file displaced committed journal"); return
	var updated: Dictionary = journal.mark(prepared, "test_step")
	if not updated.get("error", "").is_empty(): _fail("new journal promotion: " + str(updated.get("error", ""))); return
	if JSON.parse_string(FileAccess.get_file_as_string(path)).get("state") != "APPLYING" or updated.operation_id != prepared.operation_id:
		_fail("new journal step or original operation identity not installed"); return
	if FileAccess.get_file_as_string(path + ".tmp") != "{\"revision\":2":
		_fail("interrupted old temporary evidence was destroyed"); return
	var client := Client.new()
	var outbox_path := base.path_join("outbox.json")
	var outbox := {"creature_id": ID, "next_sequence": 1, "events": []}
	if not client._write_outbox(outbox_path, outbox): _fail("initial outbox promotion"); return
	var torn := FileAccess.open(outbox_path + ".tmp", FileAccess.WRITE)
	torn.store_string("{\"schema\":1,")
	torn.flush()
	torn.close()
	if client._read_outbox(outbox_path, ID).has("error"):
		_fail("torn temporary outbox corrupted committed event state"); return
	if DirAccess.rename_absolute(ProjectSettings.globalize_path(outbox_path), ProjectSettings.globalize_path(outbox_path + ".bak")) != OK:
		_fail("backup-only staging state unavailable"); return
	if client._read_outbox(outbox_path, ID).has("error") or not FileAccess.file_exists(outbox_path):
		_fail("backup-only outbox not restored"); return
	var corrupted := FileAccess.open(outbox_path, FileAccess.WRITE)
	corrupted.store_string("{\"schema\":")
	corrupted.flush()
	corrupted.close()
	if not client._read_outbox(outbox_path, ID).has("error"):
		_fail("corrupt canonical outbox silently accepted"); return
	print("M523 STORAGE BOUNDARIES: journal staging, outbox staging/backup, corrupt canonical passed (simulated file faults)")
	quit(0)

func _fail(message: String) -> void:
	push_error("M523 STORAGE BOUNDARIES ERROR: " + message)
	quit(2)
