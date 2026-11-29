extends RefCounted
## Migration registry: versioned upgrades that preserve UUIDs.
## Blueprint v1->v2 lives in blueprint.gd; this registry routes by schema.
const Blueprint = preload("res://scripts/forge/blueprint.gd")

static func migrate_blueprint(value: Dictionary) -> Dictionary:
	if typeof(value) != TYPE_DICTIONARY:
		return value
	if int(value.get("schema", 0)) < Blueprint.VERSION:
		return Blueprint.migrate(value)
	return value

static func blueprint_needs_migration(value: Dictionary) -> bool:
	return typeof(value) == TYPE_DICTIONARY and int(value.get("schema", 0)) < Blueprint.VERSION
