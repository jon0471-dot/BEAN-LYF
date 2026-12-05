extends SceneTree
## Disposable Godot user-data regression; not a crash or power-loss simulation.
const Catalog = preload("res://scripts/creature/creature_catalog.gd")
const Typed = preload("res://scripts/creature/creature_blueprint.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
var failed := 0
var passed := 0

func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		push_error("FAIL: " + label)

func _initialize() -> void:
	var first: Dictionary = Typed.fresh("Phase 2 Fern", Blueprint.uuid())
	var second: Dictionary = Typed.fresh("Phase 2 Moss", Blueprint.uuid())
	var profile_a: Dictionary = Catalog.create_life_profile(first).life_profile
	var profile_b: Dictionary = Catalog.create_life_profile(second).life_profile
	check(Catalog.save_creature(first, profile_a, 0).get("error", "").is_empty(), "first archive created")
	check(Catalog.save_creature(second, profile_b, 0).get("error", "").is_empty(), "second archive created")
	var catalog_path: String = ProjectSettings.globalize_path(Catalog.CATALOG)
	var original: String = FileAccess.get_file_as_string(catalog_path)
	var corrupted := FileAccess.open(catalog_path, FileAccess.WRITE)
	corrupted.store_string("{\"schema\":1,\"creatures\":\"damaged\"}")
	corrupted.close()
	check(not Catalog.delete_creature(str(first.id), true).is_empty(), "corrupt catalog blocks deletion")
	check(Catalog.load_creature(str(first.id)).get("error", "").is_empty() and Catalog.load_creature(str(second.id)).get("error", "").is_empty(), "both archives survive corrupt index")
	var restored := FileAccess.open(catalog_path, FileAccess.WRITE)
	restored.store_string(original)
	restored.close()
	var temp_path := ProjectSettings.globalize_path(Catalog.ROOT.path_join(".catalog." + str(first.id) + ".pending-interrupted"))
	var pending := FileAccess.open(temp_path, FileAccess.WRITE)
	pending.store_string("unknown catalog publication owner")
	pending.close()
	check(not Catalog.delete_creature(str(first.id), true).is_empty(), "conflicting catalog publication blocks completion")
	check(not Catalog.load_creature(str(first.id)).get("error", "").is_empty(), "pending deletion cannot expose archive")
	check(FileAccess.file_exists(Catalog.ROOT.path_join(".delete_" + str(first.id) + ".quarantine").path_join(str(first.id) + ".json")), "archive evidence survives in quarantine")
	DirAccess.remove_absolute(temp_path) # disposable injected conflict only
	check(Catalog.delete_creature(str(first.id), true).is_empty(), "validated deletion replay succeeds")
	var rows: Dictionary = Catalog.load_catalog()
	check(rows.get("error", "").is_empty() and rows.creatures.size() == 1 and str(rows.creatures[0].id) == str(second.id), "unrelated catalog entry survives")
	check(Catalog.load_creature(str(second.id)).get("error", "").is_empty(), "unrelated archive survives")
	print("PHASE 2 CATALOG: %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 else 0)
