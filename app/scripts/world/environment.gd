extends RefCounted
## Environment foundation: renderer-independent world data.
## Defines dimensions, ground, obstacles, interactive objects, conditions
## and creature placement. This is a data contract only; no artificial-life
## simulator is implemented in this milestone.
const Blueprint = preload("res://scripts/forge/blueprint.gd")

const SURFACE_KINDS := ["ground", "platform", "wall", "water"]
const OBJECT_KINDS := ["food", "shelter", "toy", "sensor", "decor"]

static func fresh(name: String = "Untitled environment") -> Dictionary:
	return {
		"schema": 1,
		"id": Blueprint.uuid(),
		"name": name,
		"width": 800.0,
		"height": 600.0,
		"surfaces": [],
		"obstacles": [],
		"objects": [],
		"conditions": {"light": 0.7, "temperature": 0.5, "humidity": 0.5},
		"placements": [],
	}

static func surface(kind: String, x: float, y: float, width: float, height: float) -> Dictionary:
	return {"id": Blueprint.uuid(), "kind": kind, "x": x, "y": y, "width": width, "height": height}

static func obstacle(x: float, y: float, width: float, height: float) -> Dictionary:
	return {"id": Blueprint.uuid(), "x": x, "y": y, "width": width, "height": height}

static func world_object(kind: String, x: float, y: float) -> Dictionary:
	return {"id": Blueprint.uuid(), "kind": kind, "x": x, "y": y}

static func placement(creature_id: String, x: float, y: float) -> Dictionary:
	return {"creature_id": creature_id, "x": x, "y": y}

static func validate(value: Dictionary) -> String:
	if typeof(value) != TYPE_DICTIONARY:
		return "Environment must be an object."
	if not value.has_all(["schema", "id", "name", "width", "height", "surfaces", "obstacles", "objects", "conditions", "placements"]):
		return "Missing environment fields."
	if not Blueprint.numeric(value.schema, 1, 1):
		return "Unsupported environment schema."
	if not Blueprint.valid_id(value.id):
		return "Invalid environment ID."
	if typeof(value.name) != TYPE_STRING or value.name.strip_edges().is_empty() or value.name.length() > 100:
		return "Environment name must contain 1-100 characters."
	if not Blueprint.numeric(value.width, 100.0, 5000.0) or not Blueprint.numeric(value.height, 100.0, 5000.0):
		return "Environment dimensions out of bounds."
	if typeof(value.surfaces) != TYPE_ARRAY or value.surfaces.size() > 128:
		return "Invalid surfaces."
	for s in value.surfaces:
		if typeof(s) != TYPE_DICTIONARY or not s.has_all(["id", "kind", "x", "y", "width", "height"]):
			return "Invalid surface."
		if not Blueprint.valid_id(s.id) or s.kind not in SURFACE_KINDS:
			return "Invalid surface type."
		if not Blueprint.numeric(s.x, -5000.0, 5000.0) or not Blueprint.numeric(s.y, -5000.0, 5000.0):
			return "Surface position out of bounds."
		if not Blueprint.numeric(s.width, 1.0, 5000.0) or not Blueprint.numeric(s.height, 1.0, 5000.0):
			return "Surface size out of bounds."
	if typeof(value.obstacles) != TYPE_ARRAY or value.obstacles.size() > 128:
		return "Invalid obstacles."
	for o in value.obstacles:
		if typeof(o) != TYPE_DICTIONARY or not o.has_all(["id", "x", "y", "width", "height"]):
			return "Invalid obstacle."
		if not Blueprint.valid_id(o.id):
			return "Invalid obstacle ID."
		if not Blueprint.numeric(o.x, -5000.0, 5000.0) or not Blueprint.numeric(o.y, -5000.0, 5000.0):
			return "Obstacle position out of bounds."
		if not Blueprint.numeric(o.width, 1.0, 5000.0) or not Blueprint.numeric(o.height, 1.0, 5000.0):
			return "Obstacle size out of bounds."
	if typeof(value.objects) != TYPE_ARRAY or value.objects.size() > 128:
		return "Invalid objects."
	for o in value.objects:
		if typeof(o) != TYPE_DICTIONARY or not o.has_all(["id", "kind", "x", "y"]):
			return "Invalid object."
		if not Blueprint.valid_id(o.id) or o.kind not in OBJECT_KINDS:
			return "Invalid object type."
		if not Blueprint.numeric(o.x, -5000.0, 5000.0) or not Blueprint.numeric(o.y, -5000.0, 5000.0):
			return "Object position out of bounds."
	if typeof(value.conditions) != TYPE_DICTIONARY:
		return "Invalid conditions."
	for key in ["light", "temperature", "humidity"]:
		if not value.conditions.has(key) or not Blueprint.numeric(value.conditions[key], 0.0, 1.0):
			return "Condition '%s' must be 0-1." % key
	if typeof(value.placements) != TYPE_ARRAY or value.placements.size() > 64:
		return "Invalid placements."
	for p in value.placements:
		if typeof(p) != TYPE_DICTIONARY or not p.has_all(["creature_id", "x", "y"]):
			return "Invalid placement."
		if not Blueprint.valid_id(p.creature_id):
			return "Invalid placement creature ID."
		if not Blueprint.numeric(p.x, -5000.0, 5000.0) or not Blueprint.numeric(p.y, -5000.0, 5000.0):
			return "Placement position out of bounds."
	return ""
