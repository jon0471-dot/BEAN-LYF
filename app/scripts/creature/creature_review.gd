extends RefCounted
## Converts a free-form prompt to a clearly-labeled editable local draft.
## It never presents a rule parser as an AI/model response.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const StudioSpec = preload("res://scripts/forge/creature_spec.gd")


static func draft_from_prompt(prompt: String) -> Dictionary:
	if prompt.strip_edges().is_empty() or prompt.length() > 4000:
		return {"error": "Describe a creature in 1-4,000 characters."}
	var parsed: Dictionary = StudioSpec.parse_prompt(prompt)
	if not parsed.get("error", "").is_empty():
		return {"error": str(parsed.error)}
	var project: Dictionary = parsed.project
	var blueprint := TypedBlueprint.from_project(project)
	blueprint.creation = {"method": "local_rule_parser_v1", "model_used": false}
	var validation := TypedBlueprint.validate(blueprint)
	if not validation.is_empty():
		return {"error": validation}
	return {
		"error": "",
		"blueprint": blueprint,
		"project": project,
		"generation_mode": "local_editable_draft_not_model_generation",
		"provider_state": "No configured language model was used. Every field is manually editable."
	}


static func to_forge_blueprint(blueprint: Dictionary, project: Dictionary) -> Dictionary:
	var validation := TypedBlueprint.validate(blueprint)
	if not validation.is_empty():
		return {"error": validation}
	if not project.has("legacy_blueprint") or typeof(project.legacy_blueprint) != TYPE_DICTIONARY:
		return {"error": "Compatible local renderer project is missing."}
	var result: Dictionary = project.legacy_blueprint.duplicate(true)
	result.id = blueprint.id
	result.name = blueprint.name
	result.description = blueprint.description
	for component in result.components:
		component.color = str(blueprint.body.primary_color)
	result.properties["species"] = str(blueprint.species).left(256)
	result.properties["temperament"] = str(blueprint.personality.temperament).left(256)
	result.properties["traits"] = ", ".join(PackedStringArray(blueprint.personality.traits)).left(
		256
	)
	result.properties["habitat"] = str(blueprint.body.habitat).left(256)
	validation = Blueprint.validate(result)
	if not validation.is_empty():
		return {"error": validation}
	return {"error": "", "blueprint": result}


static func correct_field(
	blueprint: Dictionary, field_path: String, new_value: Variant
) -> Dictionary:
	var result := blueprint.duplicate(true)
	var paths := field_path.split(".", false)
	if paths.is_empty() or paths.size() > 3:
		return {"error": "Correction path is invalid."}
	var current: Dictionary = result
	for index in range(paths.size() - 1):
		if not current.has(paths[index]) or typeof(current[paths[index]]) != TYPE_DICTIONARY:
			return {"error": "Correction path is invalid."}
		current = current[paths[index]]
	var key := paths[-1]
	if not current.has(key):
		return {"error": "Unknown creature field: " + field_path}
	current[key] = new_value
	var validation := TypedBlueprint.validate(result)
	if not validation.is_empty():
		return {"error": validation}
	return {"error": "", "blueprint": result}
