extends SceneTree
## Foundation checks: navigation, repositories, renderer, life/env stores.
const Config = preload("res://scripts/core/config.gd")
const AppState = preload("res://scripts/core/app_state.gd")
const AppServices = preload("res://scripts/core/app_services.gd")
const Repository = preload("res://scripts/data/repository.gd")
const Migrations = preload("res://scripts/data/migrations.gd")
const Renderer = preload("res://scripts/render/renderer.gd")
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
var passed := 0
var failed := 0
func check(ok: bool, message: String) -> void:
	if ok: passed += 1; print("PASS ", message)
	else: failed += 1; printerr("FAIL ", message)
func _initialize() -> void:
	call_deferred("_run")
func _run() -> void:
	var root_path := OS.get_environment("BEAN_LYF_TEST_ROOT").replace("\\", "/").simplify_path()
	var data := ProjectSettings.globalize_path("user://").replace("\\", "/").simplify_path()
	if root_path.is_empty() or not data.begins_with(root_path + "/"):
		printerr("Unsafe test user-data directory")
		quit(2)
		return
	# App state: navigation history and recent entities.
	var state = AppState.new()
	state.navigate("collection")
	state.navigate("forge")
	check(state.current_page == "forge" and state.history.size() == 2, "navigation history records pages")
	check(state.back() == "collection" and state.current_page == "collection", "back returns to previous page")
	state.record_recent("a")
	state.record_recent("b")
	state.record_recent("a")
	check(state.recent_entities == ["a", "b"], "recent entities deduplicate most-recent-first")
	# Services lifecycle.
	var services = AppServices.new()
	services.start()
	check(services.is_ready(), "services start with all stores")
	services.shutdown()
	check(not services.is_ready(), "services shut down cleanly")
	# Renderer contract.
	check(Renderer.renderer_id() == "renderer-2d", "renderer identifies as 2D")
	var caps: Dictionary = Renderer.capabilities()
	check(caps.dimensions == "2d" and caps.hierarchy and caps.animation, "renderer capabilities declare 2D features")
	var canvas: Control = Renderer.create_canvas()
	check(canvas != null and canvas.has_method("show_blueprint"), "renderer creates a canvas")
	var model := Blueprint.fresh()
	model.components.append(Blueprint.component("body"))
	check(Renderer.supports(model), "renderer supports valid blueprints")
	Renderer.render(canvas, model)
	check(canvas.blueprint.components.size() == 1, "renderer renders blueprint data")
	canvas.queue_free()
	# Repositories: creature rename/trash, life, environment, assets.
	var repo = Repository.new("user://f2_creatures", "user://f2_life", "user://f2_envs", "user://f2_assets")
	var creature := Blueprint.fresh()
	creature.name = "F2 Specimen"
	creature.components.append(Blueprint.component("body"))
	var saved: Dictionary = repo.creatures.save(creature, 0)
	check(saved.error.is_empty(), "repository saves creature")
	var renamed: Dictionary = repo.rename_creature(creature.id, "Renamed Specimen")
	check(renamed.error.is_empty() and repo.creatures.load_latest(creature.id).blueprint.name == "Renamed Specimen", "repository renames creature as new revision")
	check(not repo.rename_creature(creature.id, "").error.is_empty(), "repository rejects empty rename")
	var profile: Dictionary = repo.get_life_profile(creature.id)
	check(profile.error.is_empty() and profile.revision == 0, "missing life profile returns fresh default")
	profile.profile.instincts.curiosity = 0.9
	profile.profile.goals.append(LifeCore.goal("g1", "explore", 0.7))
	var life_saved: Dictionary = repo.save_life_profile(profile.profile, 0)
	check(life_saved.error.is_empty(), "repository saves life profile")
	var reloaded_life: Dictionary = repo.get_life_profile(creature.id)
	var life_round_trip_ok: bool = reloaded_life.get("error", "").is_empty() and reloaded_life.has("profile")
	if life_round_trip_ok:
		check(reloaded_life.profile.instincts.curiosity == 0.9 and reloaded_life.profile.goals.size() == 1, "life profile round trip preserves edits")
	else:
		var life_path: String = repo.life.directory.path_join(creature.id).path_join("snapshot_%020d.json" % 1)
		var disk_profile: Variant = JSON.parse_string(FileAccess.get_file_as_string(life_path))
		var simulation: Dictionary = disk_profile.get("simulation", {}) if typeof(disk_profile) == TYPE_DICTIONARY else {}
		var simulation_types := "tick=%s/%s seed=%s/%s rng=%s/%s" % [
			str(simulation.get("tick")), str(typeof(simulation.get("tick"))),
			str(simulation.get("seed")), str(typeof(simulation.get("seed"))),
			str(simulation.get("rng_state")), str(typeof(simulation.get("rng_state")))
		]
		check(false, "life profile round trip reload failed: " + str(reloaded_life.get("error", "missing profile payload")) + " (" + simulation_types + ")")
	var env_result: Dictionary = repo.create_environment("F2 Meadow")
	check(env_result.error.is_empty() and EnvironmentData.validate(env_result.environment).is_empty(), "repository creates valid environment")
	check(repo.list_environments().size() == 1, "repository lists environments")
	var asset_path := "user://f2_asset_source.txt"
	var asset_out := FileAccess.open(asset_path, FileAccess.WRITE)
	asset_out.store_string("asset bytes")
	asset_out.close()
	var imported: Dictionary = repo.import_asset(asset_path)
	check(imported.error.is_empty() and repo.list_assets().size() == 1, "repository imports local asset")
	check(not repo.import_asset("user://missing.exe").error.is_empty(), "repository rejects missing asset source")
	var trashed: Dictionary = repo.trash_creature(creature.id)
	check(trashed.error.is_empty() and repo.creatures.list_ids().is_empty(), "repository trashes creature without deleting")
	check(not repo.trash_creature(creature.id).error.is_empty(), "trashing missing creature fails safely")
	# Migrations.
	var legacy := Blueprint.fresh()
	legacy.schema = 1
	legacy.components.append(Blueprint.component("body"))
	legacy.components[0].erase("parent_id")
	legacy.components[0].erase("rotation")
	legacy.erase("animations")
	check(Migrations.blueprint_needs_migration(legacy), "migration registry detects legacy blueprint")
	var migrated: Dictionary = Migrations.migrate_blueprint(legacy)
	check(migrated.schema == 2 and migrated.id == legacy.id, "migration preserves UUIDs")
	# Repository migration: legacy snapshot loads and saves as v2.
	var legacy_store = repo.creatures
	var legacy_model := Blueprint.fresh()
	legacy_model.name = "Legacy Specimen"
	legacy_model.components.append(Blueprint.component("wing"))
	legacy_model.schema = 1
	legacy_model.components[0].erase("parent_id")
	legacy_model.components[0].erase("rotation")
	legacy_model.erase("animations")
	var legacy_saved: Dictionary = legacy_store.save(legacy_model, 0)
	check(legacy_saved.error.is_empty(), "legacy blueprint saves")
	var legacy_loaded: Dictionary = repo.load_creature(legacy_model.id)
	check(legacy_loaded.error.is_empty() and legacy_loaded.blueprint.schema == 2, "legacy snapshot migrates to v2 on load")
	check(legacy_loaded.blueprint.id == legacy_model.id and legacy_loaded.blueprint.components[0].id == legacy_model.components[0].id, "migration preserves IDs through repository")
	# Restart: fresh repository instance reads the same data.
	var repo2 = Repository.new("user://f2_creatures", "user://f2_life", "user://f2_envs", "user://f2_assets")
	check(repo2.load_creature(legacy_model.id).blueprint.name == "Legacy Specimen", "fresh repository reads persisted creature")
	var restarted_life: Dictionary = repo2.get_life_profile(creature.id)
	check(restarted_life.get("error", "").is_empty() and restarted_life.has("profile") and restarted_life.profile.instincts.curiosity == 0.9,
		"fresh repository reads persisted life profile")
	# Life behaviour/perception contracts.
	check(LifeCore.validate_perception(LifeCore.perception()).is_empty(), "default perception validates")
	check(LifeCore.validate_behaviour(LifeCore.behaviour("explore")).is_empty(), "valid behaviour validates")
	check(not LifeCore.validate_behaviour(LifeCore.behaviour("teleport")).is_empty(), "invalid behaviour action rejected")
	# Shell navigation across all product areas.
	var scene = load("res://scenes/main.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	for page in ["home", "collection", "forge", "environment", "life", "memory", "assets", "settings", "data"]:
		scene.nav[page].pressed.emit()
		check(scene.current_page == page and scene.pages[page].visible, "navigation reaches " + page)
	scene.queue_free()
	await process_frame
	print("FOUNDATION2 RESULT ", passed, " passed, ", failed, " failed")
	quit(1 if failed else 0)
