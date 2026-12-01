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


static func _remove_forge_component(result: Dictionary, component_index: int) -> void:
	var component_id := str(result.components[component_index].get("id", ""))
	for animation in result.get("animations", []):
		for track_index in range(animation.get("tracks", []).size() - 1, -1, -1):
			if str(animation.tracks[track_index].get("component_id", "")) == component_id:
				animation.tracks.remove_at(track_index)
	result.components.remove_at(component_index)


static func _sync_forge_component_count(result: Dictionary, kind: String, desired: int, body_id: String, color: String) -> void:
	var indices: Array[int] = []
	for index in range(result.components.size()):
		if str(result.components[index].get("kind", "")) == kind:
			indices.append(index)
	for slot in range(indices.size() - 1, desired - 1, -1):
		_remove_forge_component(result, indices[slot])
	while indices.size() < desired and result.components.size() < Blueprint.MAX_COMPONENTS:
		var part := Blueprint.component(kind)
		part.parent_id = body_id
		part.color = color
		part.width = 24.0 if kind == "eye" else 36.0
		part.height = 28.0 if kind == "eye" else 42.0
		var side := -1.0 if indices.size() % 2 == 0 else 1.0
		var row := int(indices.size() / 2)
		part.x = side * (28.0 + float(row) * 16.0)
		part.y = -18.0 + float(row) * 18.0 if kind == "eye" else 42.0 + float(row) * 8.0
		if kind == "wing": part.y = -4.0 + float(row) * 10.0
		if kind == "tail": part.x = 0.0; part.y = 62.0 + float(row) * 12.0
		result.components.append(part)
		indices.append(result.components.size() - 1)


static func _component_count(blueprint: Dictionary, kind: String) -> int:
	var count := 0
	for component in blueprint.components:
		if str(component.get("kind", "")) == kind:
			count += 1
	return count


static func to_forge_blueprint(blueprint: Dictionary, project: Dictionary) -> Dictionary:
	var validation := TypedBlueprint.validate(blueprint)
	if not validation.is_empty():
		return {"error": validation}
	if not project.has("legacy_blueprint") or typeof(project.legacy_blueprint) != TYPE_DICTIONARY:
		return {"error": "Compatible local renderer project is missing."}
	var result: Dictionary = project.legacy_blueprint.duplicate(true)
	var size_scale := float({"tiny": 0.62, "small": 0.82, "medium": 1.0, "large": 1.2, "giant": 1.42, "huge": 1.65}.get(str(blueprint.body.size), 1.0))
	result.id = blueprint.id
	result.name = blueprint.name
	result.description = blueprint.description
	var body_id := ""
	var eye_indices: Array[int] = []
	for index in range(result.components.size()):
		var component: Dictionary = result.components[index]
		if str(component.get("kind", "")) == "body" and body_id.is_empty():
			body_id = str(component.id)
			component.color = str(blueprint.body.primary_color)
			component.width = clampf(float(blueprint.body.proportions.get("width", 1.0)) * size_scale * 100.0, 20.0, 400.0)
			component.height = clampf(float(blueprint.body.proportions.get("height", 1.0)) * size_scale * 100.0, 20.0, 400.0)
			component.pattern = "dots" if str(blueprint.body.pattern) == "speckles" else str(blueprint.body.pattern)
		elif str(component.get("kind", "")) == "eye":
			eye_indices.append(index)
			component.color = str(blueprint.body.eye_color)
		else:
			component.color = str(blueprint.body.primary_color)
	for eye_slot in range(eye_indices.size() - 1, int(blueprint.body.eyes) - 1, -1):
		_remove_forge_component(result, eye_indices[eye_slot])
	while eye_indices.size() < int(blueprint.body.eyes):
		var eye := Blueprint.component("eye")
		eye.parent_id = body_id
		eye.color = str(blueprint.body.eye_color)
		eye.width = 22.0
		eye.height = 26.0
		var side := -1.0 if eye_indices.size() % 2 == 0 else 1.0
		var row := int(eye_indices.size() / 2)
		eye.x = side * (28.0 + float(row) * 18.0)
		eye.y = -18.0 + float(row) * 20.0
		result.components.append(eye)
		eye_indices.append(result.components.size() - 1)
	var anatomy: Dictionary = blueprint.body.get("anatomy", {})
	for definition in [["leg", int(anatomy.get("limbs", 0))], ["wing", int(anatomy.get("wings", 0))], ["tail", int(anatomy.get("tails", 0))]]:
		_sync_forge_component_count(result, str(definition[0]), int(definition[1]), body_id, str(blueprint.body.primary_color))
		if _component_count(result, str(definition[0])) != int(definition[1]):
			return {"error": "The corrected anatomy exceeds the existing 2D Forge component limit."}
	var forge_anatomy: Dictionary = anatomy.duplicate(true)
	forge_anatomy.erase("appendages")
	result.properties["anatomy"] = JSON.stringify(forge_anatomy)
	var appendage_payload := JSON.stringify(anatomy.get("appendages", []))
	var appendage_chunks := maxi(1, ceili(float(appendage_payload.length()) / 240.0))
	result.properties["anatomy_appendage_chunks"] = str(appendage_chunks)
	for chunk_index in range(appendage_chunks):
		result.properties["anatomy_appendages_%02d" % chunk_index] = appendage_payload.substr(chunk_index * 240, 240)
	result.properties["appearance_version"] = str(int(blueprint.appearance_version))
	result.properties["body_plan"] = str(blueprint.body.plan)
	result.properties["size"] = str(blueprint.body.size)
	result.properties["surface_material"] = str(blueprint.body.material)
	result.properties["markings"] = ", ".join(PackedStringArray(blueprint.body.markings))
	result.properties["accessories"] = ", ".join(PackedStringArray(blueprint.body.accessories))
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
