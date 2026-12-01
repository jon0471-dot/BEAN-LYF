extends RefCounted
## M3 local-first Creature Specification and procedural blueprint compiler.
## This is an explicit deterministic vocabulary parser, NOT an LLM or AI service.
const Blueprint = preload("res://scripts/forge/blueprint.gd")
const ModelRoles = preload("res://scripts/core/model_capability_registry.gd")
const PROJECT_SCHEMA := 1
const SPEC_SCHEMA := 1
const GENERATOR_ID := "bean-procedural-creature-v1"
const MAX_PROMPT_CHARS := 4000
const MAX_COMPONENTS := 128
const COLOR_MAP := {
	"turquoise": "#39e6d0",
	"teal": "#39e6d0",
	"cyan": "#39e6d0",
	"violet": "#9278ff",
	"purple": "#9278ff",
	"green": "#c6f36a",
	"white": "#edf3f8",
	"blue": "#6299eb",
	"red": "#eb6262",
	"yellow": "#efcc61",
	"orange": "#ef995d",
	"pink": "#ed8bc1",
	"brown": "#8b5d42",
	"black": "#18202a",
	"gold": "#d4ad55",
	"silver": "#b9c7d4",
	"coral": "#ef8069",
	"lime": "#8fc85a",
	"indigo": "#5365b7",
	"lavender": "#b39ae6",
}
const NUMBER_MAP := {
	"one": 1,
	"two": 2,
	"three": 3,
	"four": 4,
	"five": 5,
	"six": 6,
	"seven": 7,
	"eight": 8,
	"nine": 9,
	"ten": 10,
	"eleven": 11,
	"twelve": 12
}


static func _extract_name(prompt: String) -> String:
	var regex := RegEx.new()
	regex.compile("(?i)\\bcreate\\s+([A-Z][A-Z0-9_-]{0,30})")
	var found: RegExMatch = regex.search(prompt)
	if found != null:
		var candidate: String = found.get_string(1).strip_edges().trim_suffix(",").trim_suffix(".")
		if candidate.to_lower() not in ["a", "an", "the", "me"]:
			return candidate
	return "Forest Companion"


static func _number_before(prompt: String, noun: String, fallback: int) -> int:
	var regex := RegEx.new()
	(
		regex
		. compile(
			(
				"(?i)\\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[0-9]{1,2})\\s+(?:[a-z-]+\\s+){0,2}"
				+ noun
				+ "s?\\b"
			)
		)
	)
	var found: RegExMatch = regex.search(prompt)
	if found == null:
		return fallback
	var token: String = found.get_string(1).to_lower()
	var number: int = int(token) if token.is_valid_int() else int(NUMBER_MAP.get(token, fallback))
	return number


static func _first_color(prompt_lower: String) -> String:
	for color_name: String in COLOR_MAP:
		if prompt_lower.contains(color_name):
			return color_name
	return "turquoise"


static func _body_plan(prompt_lower: String) -> String:
	if prompt_lower.contains("serpentine") or prompt_lower.contains("snake") or prompt_lower.contains("worm"):
		return "serpentine"
	if prompt_lower.contains("quadruped") or prompt_lower.contains("four-legged") or prompt_lower.contains("four leg"):
		return "quadrupedal"
	if prompt_lower.contains("avian") or prompt_lower.contains("bird"):
		return "avian"
	if prompt_lower.contains("aquatic") or prompt_lower.contains("fish") or prompt_lower.contains("whale"):
		return "aquatic"
	if prompt_lower.contains("biped") or prompt_lower.contains("humanoid") or prompt_lower.contains("two-legged"):
		return "bipedal"
	if prompt_lower.contains("float") or prompt_lower.contains("hover"):
		return "floating"
	return "abstract"


static func _component(
	name: String,
	kind: String,
	mesh_kind: String,
	parent_id: String,
	position: Vector3,
	scale: Vector3,
	color: String,
	material: Dictionary = {}
) -> Dictionary:
	return {
		"id": Blueprint.uuid(),
		"name": name,
		"kind": kind,
		"mesh_kind": mesh_kind,
		"parent_id": parent_id,
		"position": [position.x, position.y, position.z],
		"rotation_degrees": [0.0, 0.0, 0.0],
		"scale": [scale.x, scale.y, scale.z],
		"color": color,
		"material":
		{"roughness": 0.42, "metallic": 0.0, "alpha": 1.0, "emission": 0.0}.merged(material, true),
		"approved": false,
	}


static func _build_components(specification: Dictionary) -> Array[Dictionary]:
	var components: Array[Dictionary] = []
	var body_color: String = str(specification.appearance.get("primary_color_hex", "#39e6d0"))
	var body := _component(
		"Body",
		"torso",
		"ellipsoid",
		"",
		Vector3.ZERO,
		Vector3(1.25, 1.48, 0.84),
		body_color,
		{"roughness": 0.58, "alpha": 0.94}
	)
	components.append(body)
	var eye_color := "#edf3f8"
	if int(specification.anatomy.get("eyes", 0)) > 0:
		for side in [-1.0, 1.0]:
			var eye := _component(
				"Eye %s" % ("L" if side < 0 else "R"),
				"eye",
				"ellipsoid",
				body.id,
				Vector3(side * 0.27, 0.23, 0.39),
				Vector3(0.30, 0.34, 0.18),
				eye_color,
				{"roughness": 0.16}
			)
			components.append(eye)
			var pupil := _component(
				"Pupil %s" % ("L" if side < 0 else "R"),
				"facial",
				"ellipsoid",
				eye.id,
				Vector3(0.025, -0.015, 0.13),
				Vector3(0.105, 0.14, 0.065),
				"#142231",
				{"roughness": 0.1}
			)
			components.append(pupil)
	if bool(specification.anatomy.get("crystal_core", false)):
		var core_color: String = body_color
		var core := _component(
			"Crystal Core",
			"core",
			"crystal",
			body.id,
			Vector3(0.0, -0.18, 0.49),
			Vector3(0.34, 0.42, 0.25),
			core_color,
			{"roughness": 0.12, "metallic": 0.12, "alpha": 0.88, "emission": 1.25}
		)
		components.append(core)
	var fin_count: int = int(specification.anatomy.get("fins", 0))
	var pairs: int = int(ceil(float(fin_count) / 2.0))
	for i in range(fin_count):
		var side := -1.0 if i % 2 == 0 else 1.0
		var row: int = int(i / 2)
		var y := 0.42 - float(row) * 0.44
		var fin := _component(
			"Fin %02d" % (i + 1),
			"fin",
			"fin",
			body.id,
			Vector3(side * (0.65 + float(row) * 0.045), y, 0.0),
			Vector3(0.74, 0.48, 0.11),
			body_color,
			{"roughness": 0.23, "metallic": 0.04, "alpha": 0.58, "emission": 0.16}
		)
		fin.rotation_degrees[2] = 18.0 * side
		components.append(fin)
	# Additional anatomy is emitted from the same declarative component
	# contract; each part is real geometry with independent transform/material.
	specification.proportions["fin_pair_count"] = pairs
	var wing_count: int = int(specification.anatomy.get("wings", 0))
	for i in range(wing_count):
		var side := -1.0 if i % 2 == 0 else 1.0
		var wing := _component(
			"Wing %02d" % (i + 1),
			"wing",
			"fin",
			body.id,
			Vector3(side * 0.63, 0.48, -0.04),
			Vector3(0.88, 0.78, 0.13),
			body_color,
			{"alpha": 0.76, "roughness": 0.32}
		)
		wing.rotation_degrees[2] = 36.0 * side
		components.append(wing)
	var limb_count: int = int(specification.anatomy.get("limbs", 0))
	for i in range(limb_count):
		var side := -1.0 if i % 2 == 0 else 1.0
		var row: int = int(i / 2)
		var limb := _component(
			"Limb %02d" % (i + 1),
			"limb",
			"capsule",
			body.id,
			Vector3(side * (0.39 + row * 0.16), -0.52, 0.0),
			Vector3(0.20, 0.66, 0.20),
			body_color
		)
		limb.rotation_degrees[2] = -22.0 * side
		components.append(limb)
	var tail_count: int = int(specification.anatomy.get("tails", 0))
	for i in range(tail_count):
		var tail := _component(
			"Tail %02d" % (i + 1),
			"tail",
			"capsule",
			body.id,
			Vector3(0.0, -0.88 - float(i) * 0.1, -0.02),
			Vector3(0.20, 0.88, 0.20),
			body_color
		)
		tail.rotation_degrees[2] = -8.0 if i % 2 == 0 else 8.0
		components.append(tail)
	var horn_count: int = int(specification.anatomy.get("horns", 0))
	for i in range(horn_count):
		var side := -1.0 if i % 2 == 0 else 1.0
		var horn := _component(
			"Horn %02d" % (i + 1),
			"custom_appendage",
			"custom_prism",
			body.id,
			Vector3(side * 0.24, 0.77, 0.0),
			Vector3(0.32, 0.48, 0.25),
			body_color
		)
		horn["shape_points"] = [[-0.45, -0.5], [0.45, -0.4], [0.0, 0.5]]
		horn.rotation_degrees[2] = -18.0 * side
		components.append(horn)
	if bool(specification.anatomy.get("separate_head", false)):
		var head := _component(
			"Head",
			"head",
			"ellipsoid",
			body.id,
			Vector3(0.0, 0.73, 0.03),
			Vector3(0.86, 0.78, 0.72),
			body_color
		)
		components.append(head)
	return components


static func _legacy_blueprint(creature_id: String, name: String, description: String) -> Dictionary:
	var blueprint: Dictionary = Blueprint.fresh()
	blueprint.id = creature_id
	blueprint.name = name.left(100)
	blueprint.description = description.left(4000)
	# The existing v2 2D contract remains a valid, separate fallback renderer.
	var body: Dictionary = Blueprint.component("body")
	body.shape = "ellipse"
	body.x = 0.0
	body.y = 0.0
	body.width = 150.0
	body.height = 180.0
	body.color = "#39e6d0"
	blueprint.components.append(body)
	for side in [-1.0, 1.0]:
		var eye: Dictionary = Blueprint.component("eye")
		eye.x = side * 32.0
		eye.y = -22.0
		eye.width = 24.0
		eye.height = 28.0
		eye.color = "#edf3f8"
		eye.parent_id = body.id
		blueprint.components.append(eye)
	return blueprint


static func parse_prompt(prompt: String) -> Dictionary:
	var clean := prompt.strip_edges()
	if clean.is_empty():
		return {"error": "Describe a creature before building a local specification."}
	if prompt.length() > MAX_PROMPT_CHARS:
		return {"error": "Prompt exceeds %d characters." % MAX_PROMPT_CHARS}
	var lower := prompt.to_lower()
	var name := _extract_name(prompt)
	var primary_color := _first_color(lower)
	var hex: String = COLOR_MAP[primary_color]
	var plan := _body_plan(lower)
	var fin_count := _number_before(lower, "fin", 4 if plan == "aquatic" else 0)
	var wing_count := _number_before(lower, "wing", 2 if plan == "avian" else 0)
	var limb_count := _number_before(lower, "limb", _number_before(lower, "leg", 4 if plan == "quadrupedal" else 2 if plan in ["bipedal", "avian"] else 0))
	var tail_count := _number_before(lower, "tail", 0)
	var horn_count := _number_before(lower, "horn", 0)
	var ear_count := _number_before(lower, "ear", 0)
	var spike_count := _number_before(lower, "spike", 0)
	var tentacle_count := _number_before(lower, "tentacle", 0)
	var segment_count := _number_before(lower, "segment", 0)
	if segment_count == 0 and lower.contains("segmented"):
		segment_count = 5
	var head_count := _number_before(lower, "head", 0)
	if head_count > 4:
		return {"error": "The typed anatomy supports at most four heads; reduce the requested count or describe a different head arrangement."}
	if tentacle_count > 8:
		return {"error": "A custom appendage group supports at most eight tentacles; split or reduce this anatomy before drafting."}
	var eye_count := _number_before(lower, "eye", 2 if lower.contains("eye") else 0)
	if lower.contains("no eye"):
		eye_count = 0
	if eye_count > 16:
		return {"error": "The typed face supports at most 16 eyes; reduce the count before drafting."}
	for count_declaration in [["fins", fin_count], ["wings", wing_count], ["limbs", limb_count], ["tails", tail_count], ["horns", horn_count], ["ears", ear_count], ["spikes", spike_count], ["segments", segment_count]]:
		if int(count_declaration[1]) > 12:
			return {"error": "The typed anatomy supports at most 12 %s; reduce the requested count before drafting." % str(count_declaration[0])}
	var traits: Array[String] = []
	for trait_name in ["curious", "playful", "calm", "protective", "independent", "affectionate", "cautious", "adventurous", "social", "shy", "friendly", "gentle", "bold"]:
		if lower.contains(trait_name):
			traits.append(trait_name)
	var requested_animations: Array[String] = []
	for pair in [
		["blink", "blink"],
		["gentle", "idle_gentle"],
		["float", "float"],
		["move", "move"],
		["react", "react"],
		["explor", "explore"]
	]:
		if lower.contains(pair[0]):
			requested_animations.append(pair[1])
	var audio_requests: Array[String] = []
	if lower.contains("voice") or lower.contains("call") or lower.contains("speak"):
		audio_requests.append("voice")
	if lower.contains("sound") or lower.contains("sfx") or lower.contains("breath"):
		audio_requests.append("movement_or_ambient_sfx")
	var effect_requests: Array[String] = []
	if lower.contains("glow") or lower.contains("bioluminescent") or lower.contains("particle"):
		effect_requests.append("glowing_particles")
	var size_name := "tiny" if lower.contains("tiny") or lower.contains("miniature") else "large" if lower.contains("large") or lower.contains("giant") else "medium" if lower.contains("medium") else "small"
	var body_width := 1.7 if lower.contains("wide") or lower.contains("broad") else 0.72 if lower.contains("slender") or lower.contains("narrow") else 1.25
	var body_height := 1.9 if lower.contains("tall") else 0.72 if lower.contains("short") or lower.contains("low") else 1.48
	var body_depth := 1.35 if lower.contains("thick") or lower.contains("bulky") else 0.68 if lower.contains("flat") else 0.84
	var food_preference := "berry"
	for food in ["berries", "fruit", "seeds", "moss", "nectar", "fish", "leaves", "insects"]:
		if lower.contains(food):
			food_preference = food
			break
	var daily_habits: Array[String] = []
	for habit in ["nocturnal", "basks", "collects shiny objects", "sleeps in a nest", "migrates", "forages", "plays at dawn"]:
		if lower.contains(habit):
			daily_habits.append(habit)
	var special_abilities: Array[String] = []
	for ability in ["gliding", "camouflage", "echolocation", "bioluminescence", "burrowing", "water breathing", "glowing particles"]:
		if lower.contains(ability) or (ability == "bioluminescence" and lower.contains("glow")):
			special_abilities.append(ability)
	var specification := {
		"schema": SPEC_SCHEMA,
		"name": name,
		"size": size_name,
		"description": clean.left(MAX_PROMPT_CHARS),
		"appearance":
		{
			"primary_color": primary_color,
			"primary_color_hex": hex,
			"translucent": lower.contains("translucent") or lower.contains("transparent"),
			"glowing":
			(
				lower.contains("glow")
				or lower.contains("bioluminescent")
				or lower.contains("crystal core")
			),
			"style":
			"magical" if lower.contains("magical") or lower.contains("fantasy") else "stylized",
			"body_plan": _body_plan(lower),
			"material": "fur" if lower.contains("fur") or lower.contains("fuzzy") else "scales" if lower.contains("scale") else "feathers" if lower.contains("feather") else "translucent" if lower.contains("translucent") else "skin",
			"eye_style": "slit" if lower.contains("slit pupil") else "oval" if lower.contains("oval eyes") else "expressive" if lower.contains("expressive") else "round",
			"eye_layout": "clustered" if lower.contains("cluster") else "vertical" if lower.contains("vertical eyes") else "asymmetric" if lower.contains("asymmetric eyes") or lower.contains("asymmetrical eyes") else "paired",
			"eye_color": "#edf3f8",
			"mouth": "beak" if lower.contains("beak") else "muzzle" if lower.contains("muzzle") else "smile" if lower.contains("mouth") or lower.contains("smile") else "none",
			"pattern": "stripes" if lower.contains("stripe") else "dots" if lower.contains("dots") or lower.contains("polka") else "speckles" if lower.contains("speckle") else "solid",
			"markings": ["stripes"] if lower.contains("stripe") else ["spots"] if lower.contains("spot") or lower.contains("freckle") else ["glow"] if lower.contains("glow") else [],
			"accessories": [],
			"body_shape": "segmented" if lower.contains("segment") else "capsule" if lower.contains("capsule") else "flat" if lower.contains("flat") else "soft_rounded" if lower.contains("rounded") or lower.contains("round") or lower.contains("soft") else "organic",
		},
		"anatomy":
		{
			"fins": fin_count,
			"wings": wing_count,
			"limbs": limb_count,
			"tails": tail_count,
			"horns": horn_count,
			"ears": ear_count,
			"spikes": spike_count,
			"segments": segment_count,
			"heads": head_count,
			"asymmetry": lower.contains("asymmetr"),
			"crystal_core": lower.contains("core") or lower.contains("heart"),
			"eyes": eye_count,
			"body": true,
			"separate_head": lower.contains("head"),
			"appendages": []
		},
		"proportions":
		{"body_width": body_width, "body_height": body_height, "body_depth": body_depth, "symmetry": "asymmetric" if lower.contains("asymmetr") else "bilateral"},
		"animation_requirements": requested_animations,
		"personality": {"traits": traits, "temperament": traits[0] if not traits.is_empty() else "curious", "preferences": {"food": food_preference}, "behaviour_requirements": []},
		"behavior": {"daily_habits": daily_habits, "special_abilities": special_abilities, "communication": "soft calls" if lower.contains("call") or lower.contains("voice") else ""},
		"movement": "gliding" if lower.contains("glid") or lower.contains("float") else "swimming" if lower.contains("swim") else "crawling" if lower.contains("crawl") else "flying" if lower.contains("fly") or lower.contains("flight") else "gentle walking",
		"audio_requirements": audio_requests,
		"vfx_requirements": effect_requests,
		"parser":
		{
			"id": "local-rule-parser-v1",
			"ai_model_used": false,
			"limitations":
			[
				"Unknown anatomy and nuanced intent are not inferred; review the specification.",
				"No model inference or external transmission was performed."
			]
		},
	}
	if lower.contains("explor"):
		specification.personality.behaviour_requirements.append("explore")
	if lower.contains("touch") or lower.contains("react"):
		specification.personality.behaviour_requirements.append("touch_response")
	if tentacle_count > 0:
		specification.anatomy.appendages.append({"kind": "tentacle", "count": tentacle_count, "symmetry": "bilateral"})
	for anatomy_entry in [
		["fin", fin_count],
		["wing", wing_count],
		["limb", limb_count],
		["tail", tail_count],
		["horn", horn_count]
	]:
		if int(anatomy_entry[1]) > 0:
			specification.anatomy.appendages.append(
				{
					"kind": anatomy_entry[0],
					"count": int(anatomy_entry[1]),
					"symmetry": "bilateral" if anatomy_entry[0] != "tail" else "centerline"
				}
			)
	var creature_id: String = Blueprint.uuid()
	var components: Array[Dictionary] = _build_components(specification)
	var seed: int = int(absf(float(clean.hash())))
	var legacy: Dictionary = _legacy_blueprint(creature_id, name, clean)
	var project := {
		"project_schema": PROJECT_SCHEMA,
		"creature_id": creature_id,
		"name": name,
		"description": clean.left(MAX_PROMPT_CHARS),
		"original_prompt": clean.left(MAX_PROMPT_CHARS),
		"specification": specification,
		"legacy_blueprint": legacy,
		"procedural":
		{
			"generator_id": GENERATOR_ID,
			"generator_version": 1,
			"seed": str(seed),
			"components": components,
			"baseline_components": components.duplicate(true),
			"mesh_assets": [],
			"animation_clips":
			[
				{
					"id": "idle",
					"kind": "procedural_bob",
					"duration_seconds": 2.4,
					"loop": true,
					"rig": "none"
				}
			],
		},
		"assets": {"references": [], "textures": [], "vfx": [], "audio": [], "dependencies": []},
		"model_provenance":
		[
			{
				"provider": "local",
				"model_id": "local-rule-parser-v1",
				"capability": "structured-specification",
				"status": "used",
				"license": "project code; no model weights",
				"transmitted": false
			}
		],
		"model_roles": ModelRoles.roles(),
		"provider_status":
		{
			"RIISHE": "not_configured_in_desktop_app",
			"GIFTZ": "not_configured_in_desktop_app",
			"LAXII": "not_configured_in_desktop_app",
			"JAZMII": "deployment_unverified_no_job_submitted",
			"NIIKI": "no_verified_runtime_in_accessible_contracts",
			"GANGZII": "speech_contract_only_sfx_unverified",
			"specialist_agents": "not_connected_to_desktop_app",
		},
		"validation":
		{
			"geometry": "pending_runtime_validation",
			"assets": "none_external",
			"approval": "pending"
		},
		"approved": false,
		"creation_history":
		[
			{
				"action": "local_prompt_parse_and_procedural_build",
				"at_unix": int(Time.get_unix_time_from_system())
			}
		],
	}
	var problem: String = validate_project(project)
	if not problem.is_empty():
		return {"error": problem}
	return {"error": "", "project": project}


static func validate_project(project: Dictionary) -> String:
	if int(project.get("project_schema", -1)) != PROJECT_SCHEMA:
		return "Unsupported creature project schema."
	if not Blueprint.valid_id(project.get("creature_id", "")):
		return "Invalid creature identity."
	if (
		project.get("name", "") is not String
		or project.name.strip_edges().is_empty()
		or project.name.length() > 100
	):
		return "Creature name must contain 1-100 characters."
	if (
		project.get("original_prompt", "") is not String
		or project.original_prompt.length() > MAX_PROMPT_CHARS
	):
		return "Invalid original prompt."
	if (
		project.get("specification") is not Dictionary
		or int(project.specification.get("schema", -1)) != SPEC_SCHEMA
	):
		return "Unsupported creature specification."
	var role_error: String = ModelRoles.validate_snapshot(project.get("model_roles", null))
	if not role_error.is_empty():
		return role_error
	if project.get("legacy_blueprint") is not Dictionary:
		return "Missing backwards-compatible 2D blueprint."
	var blueprint_error: String = Blueprint.validate(project.legacy_blueprint)
	if not blueprint_error.is_empty():
		return "Invalid legacy blueprint: " + blueprint_error
	if project.legacy_blueprint.id != project.creature_id:
		return "Creature project and legacy blueprint identities differ."
	var procedural: Dictionary = project.get("procedural", {})
	if procedural.get("generator_id", "") != GENERATOR_ID:
		return "Unknown procedural generator."
	var components = procedural.get("components", [])
	if (
		typeof(components) != TYPE_ARRAY
		or components.is_empty()
		or components.size() > MAX_COMPONENTS
	):
		return "Procedural component count is invalid."
	var seen := {}
	for component in components:
		if typeof(component) != TYPE_DICTIONARY or not Blueprint.valid_id(component.get("id", "")):
			return "Invalid procedural component identity."
		if seen.has(component.id):
			return "Duplicate procedural component identity."
		seen[component.id] = true
		if (
			component.get("mesh_kind", "")
			not in ["ellipsoid", "fin", "crystal", "capsule", "custom_prism"]
		):
			return "Unsupported procedural mesh kind."
		for vector_key in ["position", "rotation_degrees", "scale"]:
			var vector = component.get(vector_key, null)
			if typeof(vector) != TYPE_ARRAY or vector.size() != 3:
				return "Invalid component %s." % vector_key
			for axis in vector:
				if (
					typeof(axis) not in [TYPE_INT, TYPE_FLOAT]
					or not is_finite(float(axis))
					or absf(float(axis)) > 100.0
				):
					return "Component %s value is out of bounds." % vector_key
		if (
			component.get("scale", [0.0])[0] <= 0.0
			or component.scale[1] <= 0.0
			or component.scale[2] <= 0.0
		):
			return "Component scale must be positive."
		if (
			component.get("color", "") is not String
			or component.color.length() != 7
			or not component.color.begins_with("#")
		):
			return "Invalid component material colour."
		if (
			component.get("material") is not Dictionary
			or typeof(component.get("approved")) != TYPE_BOOL
		):
			return "Invalid component material or approval state."
		var shape_points = component.get("shape_points", [])
		if typeof(shape_points) != TYPE_ARRAY or shape_points.size() > 32:
			return "Invalid custom mesh profile."
		for point in shape_points:
			if typeof(point) != TYPE_ARRAY or point.size() != 2:
				return "Custom mesh points must be coordinate pairs."
			for coordinate in point:
				if (
					typeof(coordinate) not in [TYPE_INT, TYPE_FLOAT]
					or not is_finite(float(coordinate))
					or absf(float(coordinate)) > 1.0
				):
					return "Custom mesh points must be within the normalized unit profile."
	for component in components:
		var parent_id: String = str(component.get("parent_id", ""))
		if not parent_id.is_empty() and not seen.has(parent_id):
			return "Procedural component parent does not exist."
	return ""
