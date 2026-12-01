extends RefCounted
## Persistent typed creature identity/appearance/personality data, separate from
## transient Life Core state. Procedural parsing is labelled honestly as local.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const SCHEMA := 2
const LEGACY_SCHEMA := 1
const APPEARANCE_SCHEMA := 1
const MAX_TRAITS := 32


static func fresh(name: String = "Untitled creature", creature_id: String = "") -> Dictionary:
	var resolved_id := creature_id if not creature_id.is_empty() else Blueprint.uuid()
	return {
		"schema": SCHEMA,
		"appearance_schema": APPEARANCE_SCHEMA,
		"appearance_version": 0,
		"id": resolved_id,
		"name": name,
		"species": "invented life form",
		"description": "",
		"body":
		{
			"structure": "soft rounded body",
			"plan": "abstract",
			"size": "small",
			"proportions": {"width": 1.0, "height": 1.0, "depth": 1.0},
			"material": "soft organic",
			"primary_color": "#39e6d0",
			"pattern": "solid",
			"markings": [],
			"accessories": [],
			"eyes": 2,
			"eye_style": "round",
			"eye_color": "#edf3f8",
			"mouth": "smile",
			"face": "expressive",
			"anatomy": {"fins": 0, "wings": 0, "limbs": 0, "tails": 0, "horns": 0, "ears": 0, "spikes": 0, "separate_head": false},
			"movement": "gentle",
			"voice": "quiet",
			"habitat": "safe starter habitat"
		},
		"personality":
		{
			"temperament": "curious",
			"traits": ["gentle", "curious"],
			"strengths": [],
			"weaknesses": [],
			"preferences": {"food": "berry", "interaction": "gentle"}
		},
		"needs_profile":
		{"hunger_rate": 0.004, "energy_rate": 0.002, "thirst_rate": 0.002, "sleep_required": true},
		"capabilities": ["explore", "rest", "respond_to_owner"],
		"growth": {"stage": "newborn", "experience_to_grow": 20, "growth_style": "gradual"},
		"visual": {"renderer": "procedural_2d", "components": []},
		"creation": {"method": "manual_structured", "model_used": false},
	}


static func migrate(value: Dictionary) -> Dictionary:
	## Add the M5.2.2 appearance contract without changing creature identity.
	## Schema-1 records keep all existing reviewed fields and acquire safe defaults.
	var result := value.duplicate(true)
	if typeof(result.get("body")) != TYPE_DICTIONARY:
		return result
	if int(result.get("schema", LEGACY_SCHEMA)) == LEGACY_SCHEMA:
		result["schema"] = SCHEMA
		result["appearance_schema"] = APPEARANCE_SCHEMA
		result["appearance_version"] = 0
		var body: Dictionary = result.body
		body["plan"] = _infer_body_plan(str(body.get("structure", "")))
		body["markings"] = []
		body["accessories"] = []
		body["eye_style"] = "round"
		body["eye_color"] = "#edf3f8"
		body["mouth"] = "smile" if int(body.get("eyes", 2)) > 0 else "none"
	else:
		result["appearance_schema"] = int(result.get("appearance_schema", APPEARANCE_SCHEMA))
		result["appearance_version"] = int(result.get("appearance_version", 0))
	var migrated_body: Dictionary = result.body
	migrated_body["plan"] = str(migrated_body.get("plan", _infer_body_plan(str(migrated_body.get("structure", "")))))
	migrated_body["markings"] = migrated_body.get("markings", [])
	migrated_body["accessories"] = migrated_body.get("accessories", [])
	migrated_body["eye_style"] = str(migrated_body.get("eye_style", "round"))
	migrated_body["eye_color"] = str(migrated_body.get("eye_color", "#edf3f8"))
	migrated_body["mouth"] = str(migrated_body.get("mouth", "smile" if int(migrated_body.get("eyes", 2)) > 0 else "none"))
	var default_anatomy := {"fins": 4 if migrated_body.plan == "aquatic" else 0, "wings": 2 if migrated_body.plan == "avian" else 0, "limbs": 4 if migrated_body.plan == "quadrupedal" else 2 if migrated_body.plan in ["bipedal", "avian"] else 0, "tails": 1 if migrated_body.plan in ["quadrupedal", "aquatic"] else 0, "horns": 0, "ears": 0, "spikes": 0, "separate_head": false}
	if typeof(migrated_body.get("anatomy")) != TYPE_DICTIONARY:
		migrated_body["anatomy"] = default_anatomy
	else:
		for anatomy_key in default_anatomy:
			if not migrated_body.anatomy.has(anatomy_key):
				migrated_body.anatomy[anatomy_key] = default_anatomy[anatomy_key]
	return result


static func _infer_body_plan(description: String) -> String:
	var text := description.to_lower()
	if text.contains("serpent") or text.contains("snake") or text.contains("worm"):
		return "serpentine"
	if text.contains("quadruped") or text.contains("four-legged") or text.contains("four leg"):
		return "quadrupedal"
	if text.contains("avian") or text.contains("bird"):
		return "avian"
	if text.contains("aquatic") or text.contains("fish") or text.contains("whale"):
		return "aquatic"
	if text.contains("biped") or text.contains("humanoid") or text.contains("two-legged"):
		return "bipedal"
	if text.contains("float") or text.contains("hover"):
		return "floating"
	return "abstract"


static func from_legacy_blueprint(legacy: Dictionary) -> Dictionary:
	if Blueprint.validate(legacy) != "":
		return {}
	var result := fresh(str(legacy.name), str(legacy.id))
	result.description = str(legacy.description)
	var body_part: Dictionary = {}
	result.body.anatomy.limbs = 0
	result.body.anatomy.wings = 0
	result.body.anatomy.tails = 0
	var eye_count := 0
	for component in legacy.components:
		match str(component.get("kind", "")):
			"body":
				if body_part.is_empty(): body_part = component
			"eye": eye_count += 1
			"wing": result.body.anatomy.wings += 1
			"leg": result.body.anatomy.limbs += 1
			"tail": result.body.anatomy.tails += 1
	if not body_part.is_empty():
		result.body.primary_color = str(body_part.get("color", result.body.primary_color))
		result.body.structure = str(body_part.get("shape", "ellipse"))
		result.body.proportions = {
			"width": clampf(float(body_part.get("width", 100.0)) / 100.0, 0.05, 20.0),
			"height": clampf(float(body_part.get("height", 100.0)) / 100.0, 0.05, 20.0),
			"depth": 1.0,
		}
	result.body.eyes = clampi(eye_count, 0, 16)
	result.body.plan = _infer_body_plan(str(legacy.get("description", "")))
	result.visual.components = []
	return result if validate(result).is_empty() else {}


static func from_project(project: Dictionary) -> Dictionary:
	var spec: Dictionary = project.get("specification", {})
	var appearance: Dictionary = spec.get("appearance", {})
	var anatomy: Dictionary = spec.get("anatomy", {})
	var traits: Array = spec.get("personality", {}).get("traits", [])
	if traits.is_empty():
		traits = ["curious"]
	var result := fresh(
		str(project.get("name", "Untitled creature")), str(project.get("creature_id", ""))
	)
	result.description = str(project.get("description", ""))
	result.species = str(spec.get("species", "invented life form"))
	var source_proportions: Dictionary = spec.get("proportions", {})
	var safe_proportions := {"width": 1.0, "height": 1.0, "depth": 1.0}
	for key in source_proportions:
		# The rule parser names dimensions body_width/body_height/body_depth;
		# normalize only those aliases and preserve malformed numeric values so
		# validate() rejects them rather than silently using defaults.
		var target_key: String = str({"body_width": "width", "body_height": "height", "body_depth": "depth"}.get(str(key), str(key)) )
		if str(key) in ["fin_pair_count", "symmetry"]:
			continue
		safe_proportions[target_key] = source_proportions[key]
	result.appearance_schema = APPEARANCE_SCHEMA
	result.appearance_version = 0
	result.body = {
		"structure": str(appearance.get("body_shape", "organic")),
		"plan": str(appearance.get("body_plan", _infer_body_plan(str(project.get("description", ""))))),
		"size": str(spec.get("size", "small")),
		"markings": appearance.get("markings", []).duplicate(),
		"accessories": appearance.get("accessories", []).duplicate(),
		"eye_style": str(appearance.get("eye_style", "round")),
		"eye_color": str(appearance.get("eye_color", "#edf3f8")),
		"mouth": str(appearance.get("mouth", "smile" if int(anatomy.get("eyes", 0)) > 0 else "none")),

		"proportions": safe_proportions,
		"material": str(appearance.get("material", "soft organic")),
		"primary_color": str(appearance.get("primary_color_hex", "#39e6d0")),
		"pattern": str(appearance.get("pattern", "solid")),
		"eyes": int(anatomy.get("eyes", 2)),
		"face": str(appearance.get("face", "expressive")),
		"movement": str(spec.get("movement", "gentle")),
		"voice": str(spec.get("voice", "quiet")),
		"habitat": str(spec.get("habitat", "safe starter habitat")),
		"anatomy": anatomy.duplicate(true),
	}
	result.personality = {
		"temperament": str(spec.get("personality", {}).get("temperament", "curious")),
		"traits": traits.duplicate(),
		"strengths": spec.get("personality", {}).get("strengths", []).duplicate(),
		"weaknesses": spec.get("personality", {}).get("weaknesses", []).duplicate(),
		"preferences": {"food": "berry", "interaction": "gentle"},
	}
	result.visual = {
		"renderer": "procedural_3d",
		"components": project.get("procedural", {}).get("components", []).duplicate(true)
	}
	result.creation = {
		"method": str(spec.get("parser", {}).get("id", "local_rule_parser_v1")),
		"model_used": bool(spec.get("parser", {}).get("ai_model_used", false))
	}
	return result


static func _valid_hex_color(value: Variant) -> bool:
	if typeof(value) != TYPE_STRING or value.length() != 7 or not value.begins_with("#"):
		return false
	for digit in value.substr(1):
		if not "0123456789abcdefABCDEF".contains(digit):
			return false
	return true


static func validate(value: Variant) -> String:
	if (
		typeof(value) != TYPE_DICTIONARY
		or not value.has_all(
			[
				"schema",
				"appearance_schema",
				"appearance_version",
				"id",
				"name",
				"species",
				"description",
				"body",
				"personality",
				"needs_profile",
				"capabilities",
				"growth",
				"visual",
				"creation"
			]
		)
	):
		return "Creature blueprint is incomplete."
	if int(value.schema) != SCHEMA or int(value.appearance_schema) != APPEARANCE_SCHEMA or not Blueprint.valid_id(value.id):
		return "Creature blueprint schema, appearance schema or stable ID is invalid."
	if typeof(value.appearance_version) != TYPE_INT or value.appearance_version < 0 or value.appearance_version > 2147483647:
		return "Creature appearance version is invalid."
	if (
		typeof(value.name) != TYPE_STRING
		or value.name.strip_edges().is_empty()
		or value.name.length() > 100
	):
		return "Creature name must contain 1-100 characters."
	if (
		typeof(value.species) != TYPE_STRING
		or value.species.strip_edges().is_empty()
		or value.species.length() > 100
	):
		return "Species must contain 1-100 characters."
	if typeof(value.description) != TYPE_STRING or value.description.length() > 4000:
		return "Creature description exceeds its limit."
	if (
		typeof(value.body) != TYPE_DICTIONARY
		or not value.body.has_all(
			[
				"structure",
				"plan",
				"size",
				"proportions",
				"material",
				"primary_color",
				"pattern",
				"markings",
				"accessories",
				"eyes",
				"eye_style",
				"eye_color",
				"mouth",
				"anatomy",
				"face",
				"movement",
				"voice",
				"habitat"
			]
		)
	):
		return "Creature body data is incomplete."
	for key in ["structure", "size", "material", "pattern", "face", "movement", "voice", "habitat"]:
		if typeof(value.body[key]) != TYPE_STRING or value.body[key].length() > 160:
			return "Creature body field '%s' is invalid." % key
	if value.body.plan not in ["bipedal", "quadrupedal", "serpentine", "avian", "aquatic", "floating", "abstract"]:
		return "Creature body plan is unsupported."
	if value.body.eye_style not in ["round", "oval", "slit", "expressive"] or value.body.mouth not in ["none", "smile", "beak", "muzzle"]:
		return "Creature facial appearance is unsupported."
	if value.body.pattern not in ["solid", "stripes", "dots", "speckles"]:
		return "Creature surface pattern is unsupported."
	if not _valid_hex_color(value.body.eye_color):
		return "Creature eye colour must be #RRGGBB."
	if typeof(value.body.markings) != TYPE_ARRAY or value.body.markings.size() > 12:
		return "Creature markings list is invalid."
	for marking in value.body.markings:
		if marking not in ["freckles", "stripes", "spots", "glow"]:
			return "Creature marking is unsupported."
	if typeof(value.body.accessories) != TYPE_ARRAY or value.body.accessories.size() > 12:
		return "Creature accessories list is invalid."
	for accessory in value.body.accessories:
		if typeof(accessory) != TYPE_STRING or accessory not in ["leaf_crown", "necklace", "ribbon", "shell"]:
			return "Creature accessory is unsupported."
	if (
		typeof(value.body.proportions) != TYPE_DICTIONARY
		or value.body.proportions.is_empty()
		or value.body.proportions.size() > 16
	):
		return "Creature proportions are invalid."
	for proportion in value.body.proportions:
		if (
			typeof(proportion) != TYPE_STRING
			or not Blueprint.numeric(value.body.proportions[proportion], 0.05, 20.0)
		):
			return "Creature proportion is outside its safe range."
	if not _valid_hex_color(value.body.primary_color):
		return "Creature colour must be #RRGGBB."
	if typeof(value.body.eyes) != TYPE_INT or value.body.eyes < 0 or value.body.eyes > 16:
		return "Creature eye count must be 0-16."
	if typeof(value.body.anatomy) != TYPE_DICTIONARY or value.body.anatomy.size() > 24:
		return "Creature anatomy declaration is invalid."
	for anatomy_key in ["fins", "wings", "limbs", "tails", "horns", "ears", "spikes"]:
		if value.body.anatomy.has(anatomy_key) and (typeof(value.body.anatomy[anatomy_key]) != TYPE_INT or value.body.anatomy[anatomy_key] < 0 or value.body.anatomy[anatomy_key] > 12):
			return "Creature anatomy count '%s' is outside its safe range." % anatomy_key
	if value.body.anatomy.has("separate_head") and typeof(value.body.anatomy.separate_head) != TYPE_BOOL:
		return "Creature head anatomy flag is invalid."
	if (typeof(value.body.anatomy.get("appendages", [])) != TYPE_ARRAY or value.body.anatomy.get("appendages", []).size() > 32):
		return "Creature appendage declarations are invalid."
	if (
		typeof(value.personality) != TYPE_DICTIONARY
		or not value.personality.has_all(
			["temperament", "traits", "strengths", "weaknesses", "preferences"]
		)
	):
		return "Creature personality is incomplete."
	for key in ["traits", "strengths", "weaknesses"]:
		if (
			typeof(value.personality[key]) != TYPE_ARRAY
			or value.personality[key].size() > MAX_TRAITS
		):
			return "Creature personality list is invalid."
		for item in value.personality[key]:
			if typeof(item) != TYPE_STRING or item.strip_edges().is_empty() or item.length() > 80:
				return "Creature personality text is invalid."
	if (
		typeof(value.personality.temperament) != TYPE_STRING
		or value.personality.temperament.length() > 100
		or typeof(value.personality.preferences) != TYPE_DICTIONARY
		or value.personality.preferences.size() > 32
	):
		return "Creature temperament/preferences are invalid."
	if (
		typeof(value.needs_profile) != TYPE_DICTIONARY
		or not value.needs_profile.has_all(
			["hunger_rate", "energy_rate", "thirst_rate", "sleep_required"]
		)
	):
		return "Creature need profile is incomplete."
	for key in ["hunger_rate", "energy_rate", "thirst_rate"]:
		if not Blueprint.numeric(value.needs_profile[key], 0.0, 0.1):
			return "Creature need rate is outside its safe range."
	if typeof(value.needs_profile.sleep_required) != TYPE_BOOL:
		return "Sleep requirement must be boolean."
	if typeof(value.capabilities) != TYPE_ARRAY or value.capabilities.size() > 32:
		return "Creature capability list is invalid."
	for capability in value.capabilities:
		if (
			typeof(capability) != TYPE_STRING
			or (
				capability
				not in [
					"explore",
					"rest",
					"seek_resources",
					"respond_to_owner",
					"interact",
					"learn_skills"
				]
			)
		):
			return "Unknown or unsafe creature capability."
	if (
		typeof(value.growth) != TYPE_DICTIONARY
		or not value.growth.has_all(["stage", "experience_to_grow", "growth_style"])
	):
		return "Creature growth configuration is incomplete."
	if (
		typeof(value.growth.stage) != TYPE_STRING
		or value.growth.stage.length() > 40
		or typeof(value.growth.growth_style) != TYPE_STRING
		or value.growth.growth_style.length() > 80
		or typeof(value.growth.experience_to_grow) != TYPE_INT
		or value.growth.experience_to_grow < 1
		or value.growth.experience_to_grow > 100000
	):
		return "Creature growth configuration is invalid."
	if (
		typeof(value.visual) != TYPE_DICTIONARY
		or not value.visual.has_all(["renderer", "components"])
		or typeof(value.visual.renderer) != TYPE_STRING
		or typeof(value.visual.components) != TYPE_ARRAY
		or value.visual.components.size() > 128
	):
		return "Creature visual definition is invalid."
	if (
		typeof(value.creation) != TYPE_DICTIONARY
		or not value.creation.has_all(["method", "model_used"])
		or typeof(value.creation.method) != TYPE_STRING
		or typeof(value.creation.model_used) != TYPE_BOOL
	):
		return "Creature creation provenance is invalid."
	return ""
