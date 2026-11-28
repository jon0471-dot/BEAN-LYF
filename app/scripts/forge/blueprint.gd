extends RefCounted
## M2 provisional blueprint contract: plain data, independent of the renderer.
const VERSION := 1
const MAX_COMPONENTS := 64
const KINDS := ["body", "eye", "wing", "leg", "tail", "custom"]
const SHAPES := ["ellipse", "rectangle", "triangle", "polygon"]
const PATTERNS := ["solid", "stripes", "dots"]

static func uuid() -> String:
	var bytes := Crypto.new().generate_random_bytes(16)
	bytes[6] = (bytes[6] & 15) | 64
	bytes[8] = (bytes[8] & 63) | 128
	var hex := bytes.hex_encode()
	return "%s-%s-%s-%s-%s" % [hex.substr(0, 8), hex.substr(8, 4), hex.substr(12, 4), hex.substr(16, 4), hex.substr(20, 12)]

static func valid_id(value) -> bool:
	if typeof(value) != TYPE_STRING or value.length() != 36:
		return false
	for i in range(36):
		var c: String = value.substr(i, 1)
		if i in [8, 13, 18, 23]:
			if c != "-": return false
		elif not "0123456789abcdef".contains(c):
			return false
	return true

static func component(kind: String = "body") -> Dictionary:
	return {"id": uuid(), "kind": kind, "shape": "ellipse", "x": 0.0, "y": 0.0, "width": 100.0, "height": 100.0, "color": "#39e6d0", "pattern": "solid", "points": []}

static func fresh() -> Dictionary:
	return {"schema": VERSION, "id": uuid(), "name": "Untitled", "description": "", "components": [], "properties": {}}

static func numeric(value, low: float, high: float) -> bool:
	return typeof(value) in [TYPE_INT, TYPE_FLOAT] and is_finite(float(value)) and float(value) >= low and float(value) <= high

static func _on_segment(a: Vector2, b: Vector2, p: Vector2) -> bool:
	return absf((b - a).cross(p - a)) < 0.000001 and p.x >= minf(a.x, b.x) - 0.000001 and p.x <= maxf(a.x, b.x) + 0.000001 and p.y >= minf(a.y, b.y) - 0.000001 and p.y <= maxf(a.y, b.y) + 0.000001

static func _edges_intersect(a: Vector2, b: Vector2, c: Vector2, d: Vector2) -> bool:
	var ab_c := (b - a).cross(c - a)
	var ab_d := (b - a).cross(d - a)
	var cd_a := (d - c).cross(a - c)
	var cd_b := (d - c).cross(b - c)
	if _on_segment(a, b, c) or _on_segment(a, b, d) or _on_segment(c, d, a) or _on_segment(c, d, b): return true
	return ab_c * ab_d < 0.0 and cd_a * cd_b < 0.0

static func validate(value) -> String:
	if typeof(value) != TYPE_DICTIONARY: return "Blueprint must be an object."
	var keys := ["schema", "id", "name", "description", "components", "properties"]
	if not value.has_all(keys): return "Missing blueprint fields."
	for key in value:
		if key not in keys: return "Unsupported blueprint field."
	if not numeric(value.schema, VERSION, VERSION): return "Unsupported blueprint schema."
	if not valid_id(value.id): return "Invalid entity ID."
	if typeof(value.name) != TYPE_STRING or value.name.strip_edges().is_empty() or value.name.length() > 100: return "Name must contain 1–100 characters."
	if typeof(value.description) != TYPE_STRING or value.description.length() > 4000: return "Description is too long or invalid."
	if typeof(value.properties) != TYPE_DICTIONARY or value.properties.size() > 64: return "Invalid custom properties."
	for key in value.properties:
		if typeof(key) != TYPE_STRING or key.is_empty() or key.length() > 64: return "Invalid property name."
		var v = value.properties[key]
		if typeof(v) != TYPE_STRING or v.length() > 256: return "Property values must be short text."
	if typeof(value.components) != TYPE_ARRAY or value.components.size() > MAX_COMPONENTS: return "Invalid component count."
	var seen := {}
	for part in value.components:
		if typeof(part) != TYPE_DICTIONARY or not part.has_all(["id", "kind", "shape", "x", "y", "width", "height", "color", "pattern", "points"]): return "Invalid component fields."
		for key in part:
			if key not in ["id", "kind", "shape", "x", "y", "width", "height", "color", "pattern", "points"]: return "Unsupported component field."
		if not valid_id(part.id) or seen.has(part.id): return "Invalid or duplicate component ID."
		seen[part.id] = true
		if part.kind not in KINDS or part.shape not in SHAPES or part.pattern not in PATTERNS: return "Unsupported component type, shape or pattern."
		if not numeric(part.x, -500.0, 500.0) or not numeric(part.y, -500.0, 500.0) or not numeric(part.width, 1.0, 500.0) or not numeric(part.height, 1.0, 500.0): return "Component dimensions or position out of bounds."
		if typeof(part.color) != TYPE_STRING or part.color.length() != 7 or not part.color.begins_with("#"): return "Color must be #RRGGBB."
		for i in range(1, 7):
			if not "0123456789abcdefABCDEF".contains(part.color.substr(i, 1)): return "Invalid color."
		if typeof(part.points) != TYPE_ARRAY or part.points.size() > 32: return "Invalid polygon points."
		if part.shape == "polygon" and part.points.size() < 3: return "Polygon requires 3–32 points."
		var polygon := PackedVector2Array()
		for point in part.points:
			if typeof(point) != TYPE_ARRAY or point.size() != 2 or not numeric(point[0], -1, 1) or not numeric(point[1], -1, 1): return "Polygon points must be pairs between -1 and 1."
			polygon.append(Vector2(float(point[0]), float(point[1])))
		if part.shape == "polygon":
			var twice_area := 0.0
			for i in range(polygon.size()):
				var a := polygon[i]
				var b := polygon[(i + 1) % polygon.size()]
				if a.is_equal_approx(b): return "Polygon has duplicate consecutive points."
				twice_area += a.cross(b)
				for j in range(i + 1, polygon.size()):
					if j == i + 1 or (i == 0 and j == polygon.size() - 1): continue
					if _edges_intersect(a, b, polygon[j], polygon[(j + 1) % polygon.size()]): return "Polygon edges must not intersect."
			if absf(twice_area) < 0.0001 or Geometry2D.triangulate_polygon(polygon).is_empty(): return "Polygon must have a valid non-degenerate outline."
	return ""
