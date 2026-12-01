extends RefCounted
## Deterministic, bounded morphology projection from the canonical typed
## creature blueprint. The generated parts are ephemeral MeshInstance3D inputs;
## saved identity and appearance remain in the blueprint.
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")
const LifeCore = preload("res://scripts/life/life_core.gd")
const MAX_PARTS := 72
const SIZE_SCALE := {"tiny": 0.62, "small": 0.82, "medium": 1.0, "large": 1.2, "giant": 1.42, "huge": 1.65}

static func _stable_id(creature_id: String, part_key: String) -> String:
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	context.update((creature_id + ":morph:" + part_key).to_utf8_buffer())
	var hex := context.finish().hex_encode().substr(0, 32)
	return "%s-%s-4%s-%s-%s" % [hex.substr(0, 8), hex.substr(8, 4), hex.substr(13, 3), "8" + hex.substr(17, 3), hex.substr(20, 12)]

static func _part(parts: Array[Dictionary], blueprint: Dictionary, label: String, kind: String,
		position: Vector3, scale: Vector3, color: String, parent_id: String = "",
		rotation: Vector3 = Vector3.ZERO, material_overrides: Dictionary = {}) -> String:
	if parts.size() >= MAX_PARTS:
		return ""
	var surface := str(blueprint.body.material).to_lower()
	var material := {"roughness": 0.62, "metallic": 0.0, "alpha": 1.0, "emission": 0.0}
	if surface.contains("fur") or surface.contains("wool"):
		material.roughness = 0.92
	elif surface.contains("scale") or surface.contains("shell"):
		material.roughness = 0.32
		material.metallic = 0.12
	elif surface.contains("feather"):
		material.roughness = 0.7
	elif surface.contains("translucent"):
		material.roughness = 0.24
		material.alpha = 0.72
	material.merge(material_overrides, true)
	parts.append({
		"id": _stable_id(str(blueprint.id), label), "name": label, "kind": kind,
		"mesh_kind": kind, "parent_id": parent_id,
		"position": [position.x, position.y, position.z],
		"rotation_degrees": [rotation.x, rotation.y, rotation.z],
		"scale": [scale.x, scale.y, scale.z], "color": color,
		"material": material, "shape_points": [],
	})
	return str(parts[-1].id)

static func _count(anatomy: Dictionary, key: String, fallback: int, maximum: int = 12) -> int:
	# TypedBlueprint.validate has already enforced this range. Do not clamp a
	# reviewed count here: that would silently erase anatomy from the preview.
	return int(anatomy.get(key, fallback))

static func _anchor_position(anchor: String) -> Vector3:
	match anchor:
		"front": return Vector3(0.0, 0.0, 0.42)
		"back": return Vector3(0.0, -0.15, -0.42)
		"left": return Vector3(-0.48, 0.0, 0.0)
		"right": return Vector3(0.48, 0.0, 0.0)
		"top": return Vector3(0.0, 0.48, 0.0)
		"bottom": return Vector3(0.0, -0.48, 0.0)
	return Vector3.ZERO


static func build(blueprint: Dictionary) -> Dictionary:
	var problem := TypedBlueprint.validate(blueprint)
	if not problem.is_empty():
		return {"error": problem, "parts": []}
	var parts: Array[Dictionary] = []
	var body: Dictionary = blueprint.body
	var anatomy: Dictionary = body.get("anatomy", {})
	var proportions: Dictionary = body.proportions
	var width := clampf(float(proportions.get("width", 1.0)), 0.45, 2.8)
	var height := clampf(float(proportions.get("height", 1.0)), 0.45, 2.8)
	var depth := clampf(float(proportions.get("depth", 1.0)), 0.45, 2.8)
	var plan := str(body.plan)
	var body_scale := Vector3(0.68 * width, 0.76 * height, 0.48 * depth)
	match plan:
		"quadrupedal": body_scale = Vector3(0.98 * width, 0.52 * height, 0.52 * depth)
		"serpentine": body_scale = Vector3(0.58 * width, 0.44 * height, 0.46 * depth)
		"avian": body_scale = Vector3(0.62 * width, 0.78 * height, 0.45 * depth)
		"aquatic": body_scale = Vector3(0.78 * width, 0.56 * height, 0.52 * depth)
		"floating": body_scale = Vector3(0.70 * width, 0.70 * height, 0.62 * depth)
	var automatic_head := plan in ["bipedal", "quadrupedal", "avian", "aquatic"] or bool(anatomy.get("separate_head", false))
	var requested_heads := int(anatomy.get("heads", 0))
	var head_count := clampi(requested_heads, 1, 4) if requested_heads > 0 else 1 if automatic_head else 0
	var has_head := head_count > 0
	var eye_count := int(body.eyes)
	var limbs := _count(anatomy, "limbs", 2 if plan in ["bipedal", "avian"] else 4 if plan == "quadrupedal" else 0)
	var wings := _count(anatomy, "wings", 2 if plan == "avian" else 0)
	var fins := _count(anatomy, "fins", 4 if plan == "aquatic" else 0)
	var tails := _count(anatomy, "tails", 1 if plan in ["quadrupedal", "aquatic"] else 0)
	var feature_count := _count(anatomy, "horns", 0) + _count(anatomy, "ears", 0) + _count(anatomy, "spikes", 0)
	var mouth_count := 1 if str(body.mouth) != "none" else 0
	var neck_count := 1 if plan in ["bipedal", "quadrupedal", "avian"] else 0
	var pattern_count := 8 if str(body.pattern) == "dots" else 12 if str(body.pattern) == "speckles" else 3 if str(body.pattern) == "stripes" else 0
	if pattern_count == 0 and (body.markings.has("freckles") or body.markings.has("spots")): pattern_count = 12
	var segment_count := clampi(int(anatomy.get("segments", 0)), 0, 12)
	if plan == "serpentine" and segment_count == 0: segment_count = 7
	var custom_appendages: Array = anatomy.get("appendages", [])
	var custom_part_count := 0
	for appendage in custom_appendages:
		custom_part_count += int(appendage.get("count", 0))
	var part_budget: int = 1 + head_count + neck_count + mouth_count + eye_count * 2 + limbs + wings + fins + tails + feature_count + body.accessories.size() + pattern_count + segment_count + custom_part_count
	if plan == "aquatic": part_budget += 1
	if part_budget > MAX_PARTS:
		return {"error": "Reviewed anatomy exceeds the 72-part procedural mesh budget.", "parts": []}
	var body_kind := "ellipsoid"
	if str(body.structure).to_lower().contains("capsule"):
		body_kind = "capsule"
	var root_id := _part(parts, blueprint, "Body", body_kind, Vector3.ZERO, body_scale, str(body.primary_color))
	if root_id.is_empty():
		return {"error": "Creature morphology exceeded its safe part limit.", "parts": []}
	var head_id := root_id
	var head_position := Vector3.ZERO
	if has_head:
		head_position = Vector3(0.0, 0.78 * height, 0.08)
		if plan == "quadrupedal": head_position = Vector3(0.82 * width, 0.34 * height, 0.05)
		if plan == "aquatic": head_position = Vector3(0.66 * width, 0.1, 0.04)
		var head_scale := Vector3(0.42, 0.40, 0.38)
		if plan == "avian": head_scale = Vector3(0.34, 0.34, 0.32)
		for head_index in range(head_count):
			var offset := (float(head_index) - float(head_count - 1) * 0.5) * 0.64
			var position := head_position + Vector3(offset, 0.0, 0.0)
			var current_head_id := _part(parts, blueprint, "Head %02d" % (head_index + 1), "ellipsoid", position, head_scale, str(body.primary_color), root_id)
			if head_index == 0:
				head_id = current_head_id
				head_position = position
		if plan in ["bipedal", "quadrupedal", "avian"]:
			_part(parts, blueprint, "Neck", "capsule", Vector3(0.0, 0.45, 0.02), Vector3(0.16, 0.38, 0.16), str(body.primary_color), root_id)
	var face_origin := head_position if has_head else Vector3.ZERO
	if str(body.mouth) == "beak":
		_part(parts, blueprint, "Beak", "crystal", face_origin + Vector3(0.0, -0.06, 0.42), Vector3(0.20, 0.16, 0.25), "#efcc61", head_id)
	elif str(body.mouth) == "muzzle":
		_part(parts, blueprint, "Muzzle", "ellipsoid", face_origin + Vector3(0.0, -0.16, 0.40), Vector3(0.28, 0.18, 0.22), str(body.primary_color), head_id)
	elif str(body.mouth) == "smile":
		_part(parts, blueprint, "Mouth", "capsule", face_origin + Vector3(0.0, -0.24, 0.41), Vector3(0.18, 0.055, 0.04), "#593c52", head_id)
	for eye_index in range(eye_count):
		var side := -1.0 if eye_index % 2 == 0 else 1.0
		var row := int(eye_index / 2)
		var eye_position := face_origin + Vector3(side * (0.22 + row * 0.08), 0.08 - row * 0.11, 0.37)
		match str(body.get("eye_layout", "paired")):
			"clustered": eye_position = face_origin + Vector3(side * (0.10 + row * 0.055), 0.08 - row * 0.075, 0.39)
			"vertical": eye_position = face_origin + Vector3(0.0, 0.23 - float(eye_index) * 0.18, 0.38)
			"asymmetric": eye_position.x += 0.12 if eye_index % 2 == 0 else -0.04
		if bool(anatomy.get("asymmetry", false)) and eye_index % 2 == 1:
			eye_position.y += 0.12
		var eye_scale := Vector3(0.13, 0.16, 0.075)
		if body.eye_style == "oval": eye_scale = Vector3(0.10, 0.20, 0.07)
		if body.eye_style == "slit": eye_scale = Vector3(0.055, 0.18, 0.065)
		_part(parts, blueprint, "Eye %02d" % (eye_index + 1), "ellipsoid", eye_position, eye_scale, str(body.eye_color), head_id)
		_part(parts, blueprint, "Pupil %02d" % (eye_index + 1), "ellipsoid", eye_position + Vector3(0.0, -0.01, 0.065), eye_scale * 0.38, "#142231", head_id)
	for limb_index in range(limbs):
		var side := -1.0 if limb_index % 2 == 0 else 1.0
		var row := int(limb_index / 2)
		var limb_position := Vector3(side * 0.42, -0.62 + row * 0.22, 0.0)
		var limb_length := 0.48 if plan == "quadrupedal" else 0.62
		if plan == "quadrupedal": limb_position = Vector3(side * 0.68, -0.42, -0.12 + row * 0.26)
		_part(parts, blueprint, "Leg %02d" % (limb_index + 1), "capsule", limb_position, Vector3(0.14, limb_length, 0.15), str(body.primary_color), root_id, Vector3(0, 0, -side * 8.0))
	for wing_index in range(wings):
		var side := -1.0 if wing_index % 2 == 0 else 1.0
		var row := int(wing_index / 2)
		_part(parts, blueprint, "Wing %02d" % (wing_index + 1), "fin", Vector3(side * 0.72, 0.18 - row * 0.28, -0.02), Vector3(0.58, 0.72, 0.12), str(body.primary_color), root_id, Vector3(0, 0, side * 24.0), {"alpha": 0.88})
	for fin_index in range(fins):
		var side := -1.0 if fin_index % 2 == 0 else 1.0
		var row := int(fin_index / 2)
		_part(parts, blueprint, "Fin %02d" % (fin_index + 1), "fin", Vector3(side * 0.72, 0.34 - row * 0.48, -0.12), Vector3(0.38, 0.36, 0.09), str(body.primary_color), root_id, Vector3(0, 0, side * 20.0), {"alpha": 0.76})
	if segment_count > 0:
		for segment in range(segment_count):
			var t := float(segment + 1) / float(segment_count + 1)
			var radius := 0.34 * (1.0 - t * 0.58)
			var segment_position := Vector3(-0.12 + sin(t * PI * 1.7) * 0.20, -0.12 - t * 0.20, -0.04 - t * 0.1)
			if plan == "quadrupedal": segment_position = Vector3(-0.45 - t * 0.62, 0.0, -0.04)
			elif plan != "serpentine": segment_position = Vector3(0.0, -0.68 - t * 0.24, -0.06)
			_part(parts, blueprint, "Body segment %02d" % (segment + 1), "ellipsoid", segment_position, Vector3(radius, radius * 0.78, radius), str(body.primary_color), root_id, Vector3(0, 0, cos(t * PI * 1.7) * 14.0))
	for tail_index in range(tails):
		_part(parts, blueprint, "Tail %02d" % (tail_index + 1), "capsule", Vector3(0.0, -0.78, -0.18 - tail_index * 0.08), Vector3(0.16, 0.62, 0.16), str(body.primary_color), root_id, Vector3(0, 0, -12.0))
	for feature in [["horns", "Horn", "crystal"], ["ears", "Ear", "ellipsoid"], ["spikes", "Spike", "crystal"]]:
		var count := _count(anatomy, str(feature[0]), 0)
		for feature_index in range(count):
			var side := -1.0 if feature_index % 2 == 0 else 1.0
			var row := int(feature_index / 2)
			var feature_position := face_origin + Vector3(side * (0.28 + row * 0.06), 0.30 - row * 0.1, 0.0)
			_part(parts, blueprint, "%s %02d" % [str(feature[1]), feature_index + 1], str(feature[2]), feature_position, Vector3(0.12, 0.28, 0.12), str(body.primary_color), head_id)
	if plan == "aquatic":
		_part(parts, blueprint, "Tail fin", "fin", Vector3(0.0, -0.62, -0.10), Vector3(0.42, 0.52, 0.10), str(body.primary_color), root_id)
	for appendage_index in range(custom_appendages.size()):
		var definition: Dictionary = custom_appendages[appendage_index]
		var kind := str(definition.kind)
		var count := int(definition.count)
		var anchor := _anchor_position(str(definition.anchor))
		var user_offset: Array = definition.offset
		anchor += Vector3(float(user_offset[0]), float(user_offset[1]), float(user_offset[2]))
		var part_scale_array: Array = definition.scale
		var part_scale := Vector3(float(part_scale_array[0]), float(part_scale_array[1]), float(part_scale_array[2]))
		for slot in range(count):
			var side := -1.0 if slot % 2 == 0 else 1.0
			var slot_position := anchor
			if count > 1:
				slot_position.x += side * (0.14 + float(slot / 2) * 0.08)
			if bool(definition.asymmetric) or bool(anatomy.get("asymmetry", false)):
				if slot % 2 == 1: slot_position.y += 0.16
			var mesh_kind := "capsule"
			if kind in ["fin", "wing"]: mesh_kind = "fin"
			elif kind in ["horn", "spike"]: mesh_kind = "crystal"
			elif kind in ["head", "segment", "ear"]: mesh_kind = "ellipsoid"
			var part_rotation := Vector3(0.0, 0.0, -side * 18.0) if count > 1 else Vector3.ZERO
			_part(parts, blueprint, "Custom %s %02d-%02d" % [kind.capitalize(), appendage_index + 1, slot + 1], mesh_kind, slot_position, part_scale, str(definition.color), root_id, part_rotation)
	var pattern := str(body.pattern)
	var decorations := 0
	if pattern in ["dots", "speckles"] or body.markings.has("freckles") or body.markings.has("spots"):
		var rng := RandomNumberGenerator.new()
		rng.seed = LifeCore.stable_seed(str(blueprint.id))
		decorations = 8 if pattern == "dots" else 12
		for spot in range(decorations):
			var x := rng.randf_range(-0.42, 0.42)
			var y := rng.randf_range(-0.45, 0.45)
			_part(parts, blueprint, "Marking %02d" % (spot + 1), "ellipsoid", Vector3(x, y, 0.42), Vector3(0.045, 0.045, 0.025), str(body.eye_color), root_id)
	elif pattern == "stripes" or body.markings.has("stripes"):
		for stripe in range(3):
			_part(parts, blueprint, "Stripe %02d" % (stripe + 1), "ellipsoid", Vector3(0.0, 0.30 - stripe * 0.3, 0.40), Vector3(0.44, 0.035, 0.022), str(body.eye_color), root_id)
	for accessory in body.accessories:
		match str(accessory):
			"leaf_crown": _part(parts, blueprint, "Leaf crown", "fin", face_origin + Vector3(0.0, 0.48, 0.0), Vector3(0.3, 0.22, 0.08), "#6bbf69", head_id)
			"necklace": _part(parts, blueprint, "Necklace", "ellipsoid", Vector3(0.0, 0.38, 0.46), Vector3(0.34, 0.06, 0.04), "#efcc61", root_id)
			"ribbon": _part(parts, blueprint, "Ribbon", "fin", face_origin + Vector3(0.0, 0.22, -0.1), Vector3(0.24, 0.14, 0.05), "#ed8bc1", head_id)
			"shell": _part(parts, blueprint, "Shell accessory", "ellipsoid", Vector3(0.0, 0.16, -0.44), Vector3(0.36, 0.40, 0.12), "#c8a882", root_id)
	if parts.size() > MAX_PARTS:
		return {"error": "Creature morphology exceeded its safe part limit.", "parts": []}
	var size_scale := float(SIZE_SCALE[str(body.size)])
	for part in parts:
		var position: Array = part.position
		var scale: Array = part.scale
		part.position = [float(position[0]) * size_scale, float(position[1]) * size_scale, float(position[2]) * size_scale]
		part.scale = [float(scale[0]) * size_scale, float(scale[1]) * size_scale, float(scale[2]) * size_scale]
	return {"error": "", "creature_id": str(blueprint.id), "parts": parts, "seed": LifeCore.stable_seed(str(blueprint.id))}
