extends RefCounted
## Durable owner-scoped collection of reviewed creature blueprints and their
## matching Life Core profiles. Save is per-creature atomic via temp+rename.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const LifeStore = preload("res://scripts/data/life_store.gd")
const ROOT := "user://creatures"
const CATALOG := "user://creatures/catalog.json"


static func ensure_root() -> String:
	var dir := DirAccess.open("user://")
	if dir == null:
		return "Could not access the application data directory."
	var error := dir.make_dir_recursive("creatures")
	if error != OK and error != ERR_ALREADY_EXISTS:
		return "Could not create creature storage (%d)." % error
	return ""


static func _path(creature_id: String) -> String:
	return ROOT.path_join(creature_id + ".json")


## An indelible owner-local tombstone also blocks index repair and approval
## replay. Interrupted publication evidence blocks writes until inspected.
static func _deletion_pending(creature_id: String) -> bool:
	if FileAccess.file_exists(ROOT.path_join("delete_" + creature_id + ".json")):
		return true
	var dir := DirAccess.open(ROOT)
	if dir == null:
		return false
	for name in dir.get_files():
		if name.begins_with(".delete_" + creature_id + ".json.pending-"):
			return true
	for name in dir.get_directories():
		if name == "delete_" + creature_id + ".json" or name.begins_with(".delete_" + creature_id + ".json.pending-"):
			return true
	return DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(ROOT.path_join(".delete_" + creature_id + ".quarantine")))


static func _normalize_integer_field(target: Dictionary, key: String) -> void:
	var value: Variant = target.get(key)
	if typeof(value) == TYPE_FLOAT and is_finite(float(value)) and floorf(float(value)) == float(value):
		target[key] = int(value)


static func _stored_integer(value: Variant, expected: int = -1) -> bool:
	if typeof(value) not in [TYPE_INT, TYPE_FLOAT] or not is_finite(float(value)):
		return false
	if float(value) < 0.0 or float(value) >= 2147483648.0 or floorf(float(value)) != float(value):
		return false
	return expected < 0 or int(value) == expected


static func load_catalog() -> Dictionary:
	var problem := ensure_root()
	if not problem.is_empty():
		return {"error": problem, "creatures": []}
	if not FileAccess.file_exists(CATALOG):
		return {"error": "", "creatures": []}
	var file := FileAccess.open(CATALOG, FileAccess.READ)
	if file == null:
		return {"error": "Could not read creature catalog.", "creatures": []}
	var parsed: Variant = JSON.parse_string(file.get_as_text())
	if (
		typeof(parsed) != TYPE_DICTIONARY
		or not _stored_integer(parsed.get("schema"), 1)
		or not parsed.has("creatures")
		or typeof(parsed.creatures) != TYPE_ARRAY
	):
		return {"error": "Creature catalog is invalid.", "creatures": []}
	var ids := {}
	for entry in parsed.creatures:
		if (
			typeof(entry) != TYPE_DICTIONARY
			or not entry.has_all(["id", "name"])
			or not Blueprint.valid_id(entry.id)
			or typeof(entry.name) != TYPE_STRING
			or ids.has(entry.id)
		):
			return {"error": "Creature catalog entry is invalid.", "creatures": []}
		ids[entry.id] = true
	return {"error": "", "creatures": parsed.creatures.duplicate(true)}


static func load_creature(creature_id: String) -> Dictionary:
	if not Blueprint.valid_id(creature_id):
		return {"error": "Creature ID is invalid."}
	var problem := ensure_root()
	if not problem.is_empty():
		return {"error": problem}
	if _deletion_pending(creature_id):
		return {"error": "Creature deletion is pending; preserve tombstone and archive evidence."}
	if not FileAccess.file_exists(_path(creature_id)):
		return {"error": "Creature not found."}
	var file := FileAccess.open(_path(creature_id), FileAccess.READ)
	if file == null:
		return {"error": "Could not read creature."}
	var parsed: Variant = JSON.parse_string(file.get_as_text())
	if (typeof(parsed) != TYPE_DICTIONARY or not parsed.has_all(["blueprint", "life_profile"])
			or not _stored_integer(parsed.get("schema"), 1)
			or not _stored_integer(parsed.get("revision")) or int(parsed.revision) <= 0):
		return {"error": "Creature record is invalid or has an unsupported schema/revision."}
	var bp: Dictionary = TypedBlueprint.migrate(parsed.blueprint)
	_normalize_integer_field(bp, "schema")
	_normalize_integer_field(bp, "appearance_schema")
	_normalize_integer_field(bp, "appearance_version")
	if typeof(bp.get("body")) == TYPE_DICTIONARY:
		_normalize_integer_field(bp.body, "eyes")
		if typeof(bp.body.get("anatomy")) == TYPE_DICTIONARY:
			for anatomy_key in ["fins", "wings", "limbs", "tails", "horns", "ears", "spikes", "segments", "heads"]:
				_normalize_integer_field(bp.body.anatomy, anatomy_key)
			for appendage in bp.body.anatomy.get("appendages", []):
				if typeof(appendage) == TYPE_DICTIONARY:
					_normalize_integer_field(appendage, "count")
	if typeof(bp.get("growth")) == TYPE_DICTIONARY:
		_normalize_integer_field(bp.growth, "experience_to_grow")
	var validation := TypedBlueprint.validate(bp)
	if not validation.is_empty() or str(bp.id) != creature_id:
		return {"error": "Saved creature blueprint failed validation: " + validation}
	var life: Dictionary = parsed.life_profile
	var life_store = LifeStore.new()
	validation = life_store.validate(life)
	if not validation.is_empty() or str(life.creature_id) != creature_id:
		return {"error": "Saved creature life profile failed validation: " + validation}
	return {
		"error": "",
		"blueprint": bp,
		"life_profile": life,
		"revision": int(parsed.get("revision", 0))
	}


static func _write_atomic(path: String, payload: Dictionary) -> String:
	var temp_path := path + ".tmp"
	var file := FileAccess.open(temp_path, FileAccess.WRITE)
	if file == null:
		return "Could not write creature snapshot."
	var serialized := JSON.stringify(payload, "\t")
	if serialized.to_utf8_buffer().size() > 1048576:
		file.close()
		return "Creature snapshot exceeds 1 MiB."
	file.store_string(serialized)
	file.flush()
	var error := file.get_error()
	file.close()
	if error != OK:
		return "Could not flush creature snapshot (%d)." % error
	var dir := DirAccess.open(ROOT)
	if dir == null:
		return "Could not access creature storage."
	error = dir.rename(temp_path.get_file(), path.get_file())
	if error != OK:
		return "Could not atomically install creature snapshot (%d)." % error
	return ""


static func save_creature(
	blueprint: Dictionary, life_profile: Dictionary, expected_revision: int = -1
) -> Dictionary:
	var problem := ensure_root()
	if not problem.is_empty():
		return {"error": problem}
	if _deletion_pending(str(blueprint.get("id", ""))):
		return {"error": "Creature deletion is pending; refusing to save."}
	problem = TypedBlueprint.validate(blueprint)
	if not problem.is_empty():
		return {"error": problem}
	var life_store = LifeStore.new()
	problem = life_store.validate(life_profile)
	if not problem.is_empty():
		return {"error": problem}
	if (
		str(life_profile.creature_id) != str(blueprint.id)
		or str(life_profile.identity.get("id", "")) != str(blueprint.id)
	):
		return {"error": "Blueprint and life profile identities do not match."}
	var current := load_creature(str(blueprint.id))
	if current.error.is_empty():
		if expected_revision >= 0 and int(current.revision) != expected_revision:
			return {"error": "Creature changed since it was loaded; reload before saving."}
	elif FileAccess.file_exists(_path(str(blueprint.id))):
		return {"error": "Existing creature snapshot cannot be read; refusing to replace it."}
	elif expected_revision > 0:
		return {"error": "Creature snapshot disappeared since it was loaded."}
	# A corrupt catalog is not an empty index. Fail before publishing the archive.
	var catalog := load_catalog()
	if not catalog.error.is_empty():
		return {"error": catalog.error}
	var revision := int(current.get("revision", 0)) + 1
	problem = _write_atomic(
		_path(str(blueprint.id)),
		{"schema": 1, "revision": revision, "blueprint": blueprint, "life_profile": life_profile}
	)
	if not problem.is_empty():
		return {"error": problem}
	if _deletion_pending(str(blueprint.id)):
		return {"error": "Creature deletion appeared during save; preserve conflicting archive for repair."}
	var found := false
	for entry in catalog.creatures:
		if str(entry.id) == str(blueprint.id):
			entry.name = str(blueprint.name)
			found = true
			break
	if not found:
		catalog.creatures.append({"id": str(blueprint.id), "name": str(blueprint.name)})
	var catalog_path := CATALOG
	var temp_path := catalog_path + ".tmp"
	var catalog_file := FileAccess.open(temp_path, FileAccess.WRITE)
	if catalog_file == null:
		return {"error": "Creature saved but catalog update failed."}
	catalog_file.store_string(JSON.stringify({"schema": 1, "creatures": catalog.creatures}, "\t"))
	catalog_file.flush()
	catalog_file.close()
	var dir := DirAccess.open(ROOT)
	if dir == null or dir.rename(temp_path.get_file(), catalog_path.get_file()) != OK:
		return {"error": "Creature saved but catalog update failed."}
	return {"error": "", "revision": revision}


## Repair a missing catalog index entry only after validating the already-saved
## per-creature archive. This does not create another typed revision.
static func ensure_index(creature_id: String) -> String:
	if _deletion_pending(creature_id):
		return "Creature deletion is pending; refusing catalog rebuild."
	var saved := load_creature(creature_id)
	if not saved.get("error", "").is_empty():
		return "Cannot index a missing or invalid canonical creature: " + str(saved.error)
	var catalog := load_catalog()
	if not catalog.get("error", "").is_empty():
		return str(catalog.error)
	var name := str(saved.blueprint.name)
	for row in catalog.creatures:
		if str(row.id) == creature_id:
			return "" if str(row.name) == name else "Catalog name conflicts with the canonical archive."
	catalog.creatures.append({"id": creature_id, "name": name})
	if _deletion_pending(creature_id):
		return "Creature deletion appeared during catalog repair; preserve for review."
	var path := CATALOG + ".tmp"
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return "Could not write catalog repair snapshot."
	file.store_string(JSON.stringify({"schema": 1, "creatures": catalog.creatures}, "\t"))
	file.flush()
	var error := file.get_error()
	file.close()
	if error != OK or DirAccess.rename_absolute(ProjectSettings.globalize_path(path), ProjectSettings.globalize_path(CATALOG)) != OK:
		return "Could not promote catalog repair snapshot."
	var verified := load_catalog()
	if not verified.get("error", "").is_empty() or verified.creatures.filter(func(row: Dictionary) -> bool: return str(row.id) == creature_id and str(row.name) == name).size() != 1:
		return "Catalog repair could not be verified."
	return ""


static func create_life_profile(blueprint: Dictionary) -> Dictionary:
	var validation := TypedBlueprint.validate(blueprint)
	if not validation.is_empty():
		return {"error": validation}
	var life_store = LifeStore.new()
	var profile: Dictionary = life_store.fresh_profile(str(blueprint.id), str(blueprint.name))
	profile.identity.description = str(blueprint.description)
	profile.identity.attributes = {
		"species": str(blueprint.species),
		"traits": ", ".join(PackedStringArray(blueprint.personality.traits)),
		"habitat": str(blueprint.body.habitat),
		"preference_food": str(blueprint.personality.preferences.get("food", "berry")),
		"needs_profile": JSON.stringify(blueprint.needs_profile)
	}
	profile.instincts.curiosity = 0.65
	profile.instincts.sociability = 0.6
	return {"error": "", "life_profile": profile}


static func delete_creature(creature_id: String, owner_confirmed: bool) -> String:
	if not owner_confirmed:
		return "Owner confirmation is required before deleting a creature."
	if not Blueprint.valid_id(creature_id):
		return "Creature ID is invalid."
	if not ensure_root().is_empty():
		return "Creature storage is unavailable."
	var helper := ProjectSettings.globalize_path("res://../tools/phase2_delete.py")
	var output: Array = []
	var executable := "python.exe" if OS.has_feature("windows") else "python3"
	var code := OS.execute(executable, [helper, "creature", ProjectSettings.globalize_path(ROOT), creature_id,
		ProjectSettings.globalize_path("user://approval_operations")], output, true)
	return "" if code == 0 else "Creature deletion needs repair; preserve tombstone and quarantine. " + str(output)
