extends RefCounted
## Application services: lifecycle registry for stores and repositories.
## The shell creates one instance at startup and shuts it down on exit.
## No service is a Godot autoload; ownership stays with the shell.
const Config = preload("res://scripts/core/config.gd")
const CreatureStore = preload("res://scripts/forge/blueprint_store.gd")
const LifeStore = preload("res://scripts/data/life_store.gd")
const EnvironmentStore = preload("res://scripts/data/env_store.gd")
const AssetStore = preload("res://scripts/data/asset_store.gd")
const CreatureProjectStore = preload("res://scripts/data/creature_project_store.gd")

var creatures = null
var life = null
var environments = null
var assets = null
var creature_projects = null
var started := false

func start() -> void:
	creatures = CreatureStore.new(Config.CREATURE_DIR)
	life = LifeStore.new(Config.LIFE_DIR)
	environments = EnvironmentStore.new(Config.ENVIRONMENT_DIR)
	assets = AssetStore.new(Config.ASSET_DIR)
	creature_projects = CreatureProjectStore.new(Config.CREATURE_PROJECT_DIR)
	started = true

func shutdown() -> void:
	# Stores hold no open handles between calls; nothing to flush.
	# Kept as an explicit lifecycle hook so future services (caches,
	# renderers) can release resources deterministically.
	creature_projects = null
	started = false

func is_ready() -> bool:
	return started and creatures != null and life != null and environments != null and assets != null and creature_projects != null
