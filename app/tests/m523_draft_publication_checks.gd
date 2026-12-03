extends SceneTree
## Godot-side immutable revision and preserved-evidence checks.
const Drafts = preload("res://scripts/creature/imagination_draft_store.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
var failed := 0
var passed := 0

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("DRAFT PUBLICATION FAILED: " + label)

func _initialize() -> void:
	var folder := "user://m523_draft_publish_" + Blueprint.uuid()
	var drafts = Drafts.new(folder)
	var id := Blueprint.uuid()
	var candidate: Dictionary = Typed.from_project(Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four eyes.").project)
	candidate.id = Blueprint.uuid()
	var first: Dictionary = drafts.save_draft(id, candidate, "MIRA", 0)
	check(first.get("error", "").is_empty() and int(first.get("revision", 0)) == 1, "durable first revision published")
	var path := folder.path_join(id)
	var first_file := path.path_join("draft_%020d.json" % 1)
	var before := FileAccess.get_file_as_bytes(first_file)
	var second_file := path.path_join("draft_%020d.json" % 2)
	var interrupted := second_file + ".tmp"
	var tmp := FileAccess.open(interrupted, FileAccess.WRITE)
	tmp.store_string("{partial")
	tmp.close()
	var rejected: Dictionary = drafts.save_draft(id, candidate, "MIRA", 1)
	check(str(rejected.get("error", "")).contains("preserve evidence") and FileAccess.get_file_as_bytes(interrupted).get_string_from_utf8() == "{partial" and FileAccess.get_file_as_bytes(first_file) == before and not FileAccess.file_exists(second_file), "interrupted legacy temporary preserved without truncation")
	var bad := FileAccess.open(second_file, FileAccess.WRITE)
	bad.store_string("{\"schema\":1}")
	bad.close()
	var blocked: Dictionary = drafts.save_draft(id, candidate, "MIRA", 1)
	check(not blocked.get("error", "").is_empty() and FileAccess.get_file_as_bytes(second_file).get_string_from_utf8() == "{\"schema\":1}" and FileAccess.get_file_as_bytes(first_file) == before, "damaged authoritative revision never replaced")
	print("M523 DRAFT PUBLICATION: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)
