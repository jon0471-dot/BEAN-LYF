extends RefCounted
## Editable animation data and deterministic sampling.
## Animations are plain blueprint data (see blueprint.gd); this module only
## builds presets and samples them. It never owns creature state and never
## mutates the blueprint. Playback is a pure function of (animation, time).
const Blueprint = preload("res://scripts/forge/blueprint.gd")

static func animation(id: String, name: String, duration: float, loop: bool, tracks: Array) -> Dictionary:
	return {"id": id, "name": name, "duration": duration, "loop": loop, "tracks": tracks}

static func track(component_id: String, property: String, keyframes: Array) -> Dictionary:
	return {"component_id": component_id, "property": property, "keyframes": keyframes}

static func keyframe(time: float, value: float) -> Dictionary:
	return {"time": time, "value": value}

## Build one of the six built-in presets for a blueprint. Returns {} when the
## preset needs a component kind the blueprint does not contain.
static func preset(name: String, blueprint: Dictionary) -> Dictionary:
	var body := _first_of_kind(blueprint, "body")
	var eye := _first_of_kind(blueprint, "eye")
	var wing := _first_of_kind(blueprint, "wing")
	match name:
		"idle":
			if body < 0: return {}
			var id: String = blueprint.components[body].id
			var base_y: float = float(blueprint.components[body].y)
			return animation(Blueprint.uuid(), "Idle", 2.0, true, [
				track(id, "y", [keyframe(0.0, base_y), keyframe(1.0, base_y - 6.0), keyframe(2.0, base_y)])
			])
		"blink":
			if eye < 0: return {}
			var id: String = blueprint.components[eye].id
			var base_h: float = float(blueprint.components[eye].height)
			return animation(Blueprint.uuid(), "Blink", 1.2, true, [
				track(id, "height", [keyframe(0.0, base_h), keyframe(0.1, 2.0), keyframe(0.2, base_h), keyframe(1.2, base_h)])
			])
		"bob":
			if body < 0: return {}
			var id: String = blueprint.components[body].id
			var base_y: float = float(blueprint.components[body].y)
			return animation(Blueprint.uuid(), "Bob", 1.0, true, [
				track(id, "y", [keyframe(0.0, base_y), keyframe(0.5, base_y - 14.0), keyframe(1.0, base_y)])
			])
		"turn":
			if body < 0: return {}
			var id: String = blueprint.components[body].id
			var base_r: float = float(blueprint.components[body].get("rotation", 0.0))
			return animation(Blueprint.uuid(), "Turn", 2.0, true, [
				track(id, "rotation", [keyframe(0.0, base_r), keyframe(1.0, base_r + 25.0), keyframe(2.0, base_r)])
			])
		"move":
			if body < 0: return {}
			var id: String = blueprint.components[body].id
			var base_x: float = float(blueprint.components[body].x)
			return animation(Blueprint.uuid(), "Move", 2.0, true, [
				track(id, "x", [keyframe(0.0, base_x), keyframe(1.0, base_x + 30.0), keyframe(2.0, base_x)])
			])
		"interact":
			if body < 0: return {}
			var id: String = blueprint.components[body].id
			var base_x: float = float(blueprint.components[body].x)
			var base_y: float = float(blueprint.components[body].y)
			return animation(Blueprint.uuid(), "Interact", 1.5, false, [
				track(id, "x", [keyframe(0.0, base_x), keyframe(0.75, base_x + 18.0), keyframe(1.5, base_x)]),
				track(id, "y", [keyframe(0.0, base_y), keyframe(0.75, base_y - 18.0), keyframe(1.5, base_y)])
			])
	return {}

static func _first_of_kind(blueprint: Dictionary, kind: String) -> int:
	if typeof(blueprint) != TYPE_DICTIONARY or typeof(blueprint.get("components")) != TYPE_ARRAY:
		return -1
	for i in range(blueprint.components.size()):
		if blueprint.components[i].get("kind") == kind:
			return i
	return -1

## Deterministic sample: returns {component_id: {property: value}}.
## Looping animations wrap time; non-looping clamp to the last keyframe.
static func sample(anim: Dictionary, time: float) -> Dictionary:
	var result := {}
	if typeof(anim) != TYPE_DICTIONARY or typeof(anim.get("tracks")) != TYPE_ARRAY:
		return result
	var duration: float = float(anim.get("duration", 1.0))
	var t: float = time
	if anim.get("loop", true):
		t = fposmod(time, duration) if duration > 0.0 else 0.0
	else:
		t = clampf(time, 0.0, duration)
	for tr in anim.tracks:
		if typeof(tr) != TYPE_DICTIONARY or typeof(tr.get("keyframes")) != TYPE_ARRAY:
			continue
		var frames: Array = tr.keyframes
		if frames.is_empty():
			continue
		var value: float = _sample_track(frames, t)
		if not result.has(tr.component_id):
			result[tr.component_id] = {}
		result[tr.component_id][tr.property] = value
	return result

static func _sample_track(frames: Array, t: float) -> float:
	if t <= float(frames[0].time):
		return float(frames[0].value)
	for i in range(frames.size() - 1):
		var a: Dictionary = frames[i]
		var b: Dictionary = frames[i + 1]
		if t >= float(a.time) and t <= float(b.time):
			var span: float = float(b.time) - float(a.time)
			if span <= 0.0:
				return float(b.value)
			var f: float = (t - float(a.time)) / span
			return lerpf(float(a.value), float(b.value), f)
	return float(frames[frames.size() - 1].value)
