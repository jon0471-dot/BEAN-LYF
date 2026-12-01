extends SceneTree
## Diagnostic only: proves an actual SIGKILL after the first Forge approval
## snapshot leaves an incomplete cross-store operation. Does not claim recovery.
const MainScene = preload("res://scenes/main.tscn")
const MainApp = preload("res://scripts/main.gd")
const Repository = preload("res://scripts/data/repository.gd")
const Spec = preload("res://scripts/forge/creature_spec.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const Catalog = preload("res://scripts/creature/creature_catalog.gd")

class CrashAfterForgeRepository extends Repository:
	func save_creature(blueprint: Dictionary, expected_revision: int) -> Dictionary:
		var result: Dictionary = super.save_creature(blueprint, expected_revision)
		if result.get("error", "").is_empty():
			var marker := FileAccess.open(OS.get_environment("M523_PROBE_MARKER"), FileAccess.WRITE)
			if marker != null:
				marker.store_string(JSON.stringify({"checkpoint": "forge_snapshot", "creature_id": str(blueprint.id), "revision": int(result.revision)}))
				marker.flush()
				marker.close()
			# The independent Python controller must SIGKILL this process here.
			OS.delay_msec(30000)
		return result


func _initialize() -> void:
	await _run()
	quit(0)


func _run() -> void:
	var base := "user://m523_diagnostic_probe"
	var phase := OS.get_environment("M523_PROBE_PHASE")
	var app: MainApp = MainScene.instantiate() as MainApp
	if phase == "kill":
		app.repo = CrashAfterForgeRepository.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	else:
		app.repo = Repository.new(base.path_join("forge"), base.path_join("life"), base.path_join("habitats"), base.path_join("assets"))
	root.add_child(app)
	await process_frame
	if phase == "kill":
		var parsed: Dictionary = Spec.parse_prompt("MIRA is a small aquatic creature with two heads and four expressive eyes, four fins, turquoise skin, and a curious personality.")
		if not parsed.get("error", "").is_empty():
			push_error("Probe prompt failed: " + str(parsed.error))
			quit(2)
			return
		var candidate: Dictionary = TypedBlueprint.from_project(parsed.project)
		candidate.creation = {"method": "local_rule_parser_v1", "model_used": false}
		var result: Dictionary = app._approve_imagination_creature(candidate, "", "", 0)
		push_error("Probe checkpoint was not killed externally: " + str(result))
		quit(3)
		return
	if phase == "inspect":
		var ids := app.repo.list_creatures()
		var catalog: Dictionary = Catalog.load_catalog()
		var entry_id := str(ids[0].id) if ids.size() == 1 else ""
		var typed: Dictionary = Catalog.load_creature(entry_id) if not entry_id.is_empty() else {"error": "no Forge ID"}
		var life: Dictionary = app.repo.get_life_profile(entry_id) if not entry_id.is_empty() else {"error": "no Forge ID"}
		var diagnosis := {"phase": "after_restart", "forge_count": ids.size(),
			"creature_id": entry_id, "typed_error": str(typed.get("error", "")),
			"catalog_count": catalog.get("creatures", []).size(),
			"life_revision": int(life.get("revision", -1)),
			"habitat_count": app.repo.list_environments().size()}
		print("M523 CRASH DIAGNOSTIC: " + JSON.stringify(diagnosis))
		if ids.size() != 1 or typed.get("error", "").is_empty() or not catalog.get("creatures", []).is_empty() or life.get("revision", -1) != 0 or app.repo.list_environments().size() != 0:
			push_error("Unexpected probe state; inspect authoritative stores before any repair")
			quit(4)
		return
	push_error("Unknown diagnostic phase")
	quit(5)
