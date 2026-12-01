extends RefCounted
## Persistent typed creature identity/appearance/personality data, separate from
## transient Life Core state. Procedural parsing is labelled honestly as local.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const SCHEMA := 1
const MAX_TRAITS := 32


static func fresh(name: String = "Untitled creature", creature_id: String = "") -> Dictionary:
	var resolved_id := creature_id if not creature_id.is_empty() else Blueprint.uuid()
	return {
		"schema": SCHEMA,
		"id": resolved_id,
		"name": name,
		"species": "invented life form",
		"description": "",
		"body":
		{
			"structure": "soft rounded body",
			"size": "small",
			"proportions": {"width": 1.0, "height": 1.0, "depth": 1.0},
			"material": "soft organic",
			"primary_color": "#39e6d0",
			"pattern": "solid",
			"eyes": 2,
			"face": "expressive",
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
		if str(key) == "fin_pair_count":
			continue
		if (
			typeof(source_proportions[key]) in [TYPE_INT, TYPE_FLOAT]
			and is_finite(float(source_proportions[key]))
			and float(source_proportions[key]) >= 0.05
			and float(source_proportions[key]) <= 20.0
		):
			safe_proportions[str(key)] = float(source_proportions[key])
	result.body = {
		"structure": str(appearance.get("body_shape", "organic")),
		"size": str(spec.get("size", "small")),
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


static func validate(value: Variant) -> String:
	if (
		typeof(value) != TYPE_DICTIONARY
		or not value.has_all(
			[
				"schema",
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
	if int(value.schema) != SCHEMA or not Blueprint.valid_id(value.id):
		return "Creature blueprint schema or stable ID is invalid."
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
				"size",
				"proportions",
				"material",
				"primary_color",
				"pattern",
				"eyes",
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
	if (
		typeof(value.body.primary_color) != TYPE_STRING
		or value.body.primary_color.length() != 7
		or not value.body.primary_color.begins_with("#")
	):
		return "Creature colour must be #RRGGBB."
	for digit in value.body.primary_color.substr(1):
		if not "0123456789abcdefABCDEF".contains(digit):
			return "Creature colour must be #RRGGBB."
	if typeof(value.body.eyes) != TYPE_INT or value.body.eyes < 0 or value.body.eyes > 16:
		return "Creature eye count must be 0-16."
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


static func migrate(value: Dictionary) -> Dictionary:
	var migrated := value.duplicate(true)
	# This v1 typed format is immutable; unknown future versions fail closed.
	return migrated
