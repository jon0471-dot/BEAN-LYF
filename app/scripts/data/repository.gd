extends RefCounted
## Repository layer: unified {error, ...} API over the snapshot stores.
## Application pages depend on repositories, not on storage details.
## The Forge editor still uses its store directly (existing, tested);
## new pages use these repositories. All methods validate before writing.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const BlueprintStore = preload("res://scripts/forge/blueprint_store.gd")
const LifeStore = preload("res://scripts/data/life_store.gd")
const EnvironmentStore = preload("res://scripts/data/env_store.gd")
const AssetStore = preload("res://scripts/data/asset_store.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const EnvironmentData = preload("res://scripts/world/environment.gd")
const Config = preload("res://scripts/core/config.gd")

var creatures = null
var life = null
var environments = null
var assets = null

func _init(creature_dir: String = Config.CREATURE_DIR, life_dir: String = Config.LIFE_DIR, env_dir: String = Config.ENVIRONMENT_DIR, asset_dir: String = Config.ASSET_DIR) -> void:
	creatures = BlueprintStore.new(creature_dir)
	life = LifeStore.new(life_dir)
	environments = EnvironmentStore.new(env_dir)
	assets = AssetStore.new(asset_dir)

func save_creature(blueprint: Dictionary, expected_revision: int) -> Dictionary:
	return creatures.save(blueprint, expected_revision)

func load_creature(id: String) -> Dictionary:
	return creatures.load_latest(id)

func import_blueprint(path: String) -> Dictionary:
	return creatures.read_json(path)

func export_blueprint(blueprint: Dictionary, parent: String) -> Dictionary:
	return creatures.export_new(blueprint, parent)

func list_creatures() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	for id in creatures.list_ids():
		var loaded: Dictionary = creatures.load_latest(id)
		if loaded.error.is_empty():
			result.append({"id": id, "name": loaded.blueprint.name, "components": loaded.blueprint.components.size(), "revision": loaded.revision})
		else:
			result.append({"id": id, "name": "Unreadable draft", "components": 0, "revision": 0, "error": loaded.error})
	return result

func rename_creature(id: String, new_name: String) -> Dictionary:
	var loaded: Dictionary = creatures.load_latest(id)
	if not loaded.error.is_empty(): return {"error": loaded.error}
	var candidate: Dictionary = loaded.blueprint.duplicate(true)
	candidate.name = new_name.strip_edges()
	var problem: String = Blueprint.validate(candidate)
	if not problem.is_empty(): return {"error": problem}
	var saved: Dictionary = creatures.save(candidate, loaded.revision)
	if not saved.error.is_empty(): return {"error": saved.error}
	return {"error": "", "revision": saved.revision}

## Moves a creature folder to the trash instead of deleting it.
## Nothing is permanently discarded; restore is a manual folder move.
func trash_creature(id: String) -> Dictionary:
	if not Blueprint.valid_id(id): return {"error": "Invalid creature ID."}
	var source: String = creatures.directory.path_join(id)
	if not DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(source)):
		return {"error": "Creature folder unavailable."}
	if DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(Config.TRASH_DIR)) != OK:
		return {"error": "Trash folder unavailable."}
	var target := Config.TRASH_DIR.path_join(id + "-" + str(int(Time.get_unix_time_from_system())))
	if DirAccess.rename_absolute(ProjectSettings.globalize_path(source), ProjectSettings.globalize_path(target)) != OK:
		return {"error": "Could not move creature to trash; original retained."}
	return {"error": "", "path": target}

func get_life_profile(creature_id: String) -> Dictionary:
	if not Blueprint.valid_id(creature_id):
		return {"error": "Invalid creature reference."}
	var loaded: Dictionary = life.load_latest(creature_id)
	var creature: Dictionary = creatures.load_latest(creature_id)
	if loaded.error.is_empty():
		# Trashed creatures retain their life snapshots and identity; if the
		# blueprint is still in the active repository, keep its name current.
		if creature.error.is_empty():
			var blueprint: Dictionary = creature.blueprint
			loaded.profile.identity = {
				"id": creature_id,
				"name": str(blueprint.name),
				"description": str(blueprint.description),
				"attributes": loaded.profile.identity.get("attributes", {}).duplicate(true),
			}
		return loaded
	if loaded.error == "Life profile folder unavailable." or loaded.error == "No life snapshots available.":
		if not creature.error.is_empty():
			return {"error": "Life profiles require an existing saved creature: " + creature.error}
		return {"profile": life.fresh_profile(creature_id, str(creature.blueprint.name), str(creature.blueprint.description)), "revision": 0, "error": ""}
	return loaded

func save_life_profile(profile: Dictionary, expected_revision: int) -> Dictionary:
	return life.save(profile, expected_revision)

func list_environments() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	for id in environments.list_ids():
		var loaded: Dictionary = environments.load_latest(id)
		if loaded.error.is_empty():
			result.append({"id": id, "name": loaded.environment.name, "revision": loaded.revision})
		else:
			result.append({"id": id, "name": "Unreadable environment", "revision": 0, "error": loaded.error})
	return result

func create_environment(name: String) -> Dictionary:
	var env: Dictionary = EnvironmentData.fresh(name.strip_edges())
	var problem: String = EnvironmentData.validate(env)
	if not problem.is_empty(): return {"error": problem}
	var saved: Dictionary = environments.save(env, 0)
	if not saved.error.is_empty(): return {"error": saved.error}
	return {"error": "", "environment": env, "revision": saved.revision}

func list_assets() -> Array[Dictionary]:
	return assets.list_assets()

func import_asset(source_path: String) -> Dictionary:
	return assets.import_file(source_path)
