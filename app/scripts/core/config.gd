extends RefCounted
## Application configuration: version, paths and global limits.
## Pure data; no Godot nodes, no renderer dependency.
const APP_NAME := "BEAN LYF"
const APP_VERSION := "0.2.0-foundation"
const BLUEPRINT_SCHEMA := 2
const LIFE_SCHEMA := 1
const ENVIRONMENT_SCHEMA := 1
const MAX_SNAPSHOT_BYTES := 262144
const USER_ROOT := "user://"
const CREATURE_DIR := "user://creature_drafts"
const LIFE_DIR := "user://life_profiles"
const ENVIRONMENT_DIR := "user://environments"
const ASSET_DIR := "user://assets"
const CREATURE_PROJECT_DIR := "user://creature_projects"
const CREATURE_PROJECT_SCHEMA := 1
const TRASH_DIR := "user://creature_trash"

static func user_path(relative: String) -> String:
	return USER_ROOT.path_join(relative)
