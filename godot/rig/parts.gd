extends RefCounted
## A bounded geometry vocabulary for identity-specific accessories and anatomy.
## Descriptions never select scene paths, scripts, arbitrary properties or shaders.

const SHAPES := ["sphere", "box", "cylinder", "cone", "torus", "capsule", "fin"]
const LIMIT := 12


static func _vector(raw: Variant, low: float, high: float) -> Vector3:
	if not raw is Array or raw.size() != 3:
		return Vector3.INF
	var result := Vector3.ZERO
	for i in range(3):
		if typeof(raw[i]) not in [TYPE_INT, TYPE_FLOAT] or not is_finite(float(raw[i])):
			return Vector3.INF
		result[i] = clampf(float(raw[i]), low, high)
	return result


static func _tint(value: Variant, palette: Dictionary) -> Color:
	if value is String:
		if palette.has(value):
			return palette[value]
		if value.length() == 7 and value.begins_with("#") and Color.html_is_valid(value):
			return Color.html(value)
	return palette.accent


static func _primitive(shape: String) -> PrimitiveMesh:
	if shape == "torus":
		var ring := TorusMesh.new()
		ring.inner_radius = 0.304
		ring.outer_radius = 0.5
		ring.rings = 40
		ring.ring_segments = 16
		return ring
	if shape == "capsule":
		var pill := CapsuleMesh.new()
		pill.radius = 0.30
		pill.height = 1.0
		pill.radial_segments = 28
		pill.rings = 12
		return pill
	var cylinder := CylinderMesh.new()
	cylinder.height = 1.0
	cylinder.bottom_radius = 0.5
	cylinder.top_radius = 0.0 if shape == "cone" else 0.5
	cylinder.radial_segments = 32
	cylinder.rings = 1
	return cylinder


static func _spawn(geo: RefCounted, anchor: Node3D, label: String, shape: String,
		at: Vector3, dimensions: Vector3, angles: Vector3, mat: Material) -> MeshInstance3D:
	var part: MeshInstance3D
	if shape in ["sphere", "box", "fin"]:
		var power := 1.0 if shape == "sphere" else (0.23 if shape == "box" else 0.82)
		var taper := 0.78 if shape == "fin" else 0.0
		part = geo.part(anchor, label, at, Vector3.ONE, mat, power, taper, 32)
	else:
		part = MeshInstance3D.new()
		part.name = label
		part.mesh = _primitive(shape)
		part.material_override = mat
		anchor.add_child(part)
	part.position = at
	part.rotation_degrees = angles
	# Normalize the mesh's actual dimensions, including the thin axis of a torus.
	part.scale = dimensions / part.mesh.get_aabb().size
	return part


static func _fit(part: MeshInstance3D, anchor_height: float, factor: float) -> float:
	var bounds := part.transform * part.mesh.get_aabb()
	var base := anchor_height + factor * bounds.position.y
	if base < 0.0:
		part.position.y -= base / factor
		bounds.position.y -= base / factor
	var far_x := maxf(absf(bounds.position.x), absf(bounds.end.x))
	var far_z := maxf(absf(bounds.position.z), absf(bounds.end.z))
	var radius := factor * Vector2(far_x, far_z).length()
	var top := anchor_height + factor * bounds.end.y
	# Leave headroom for breathing and use the full turntable radius.
	return minf(1.0, minf(2.04 / maxf(radius, 0.1), 3.83 / maxf(top, 0.1)))


static func attach(raw: Variant, head: Node3D, body: Node3D, head_height: float,
		body_height: float, geo: RefCounted, palette: Dictionary) -> float:
	if not raw is Array:
		return 1.0
	var fit := 1.0
	for i in range(mini(raw.size(), LIMIT)):
		if not raw[i] is Dictionary:
			continue
		var spec: Dictionary = raw[i]
		if not spec.get("shape") is String or not spec.get("parent") is String:
			continue
		var shape: String = spec.shape.to_lower()
		var parent: String = spec.parent.to_lower()
		if shape not in SHAPES or parent not in ["head", "spine"]:
			continue
		var at := _vector(spec.get("position"), -1.8, 1.8)
		var dimensions := _vector(spec.get("size"), 0.03, 2.4)
		var angles := _vector(spec.get("rotation", [0, 0, 0]), -360, 360)
		if not at.is_finite() or not dimensions.is_finite() or not angles.is_finite():
			continue
		var anchor := head if parent == "head" else body
		var height := head_height if parent == "head" else body_height
		var color := _tint(spec.get("color"), palette)
		var mat: Material = geo.surface(color, 0.44)
		var label := "Part%02d_" % i
		if spec.get("name") is String:
			label += spec.name.left(28).strip_edges().validate_node_name().replace(" ", "_")
		else:
			label += shape
		var part := _spawn(geo, anchor, label, shape, at, dimensions, angles, mat)
		fit = minf(fit, _fit(part, height, anchor.scale.y))
		var reflected := Vector3(angles.x, -angles.y, -angles.z)
		if spec.get("mirror") is bool and spec.mirror and (not is_zero_approx(at.x) or reflected != angles):
			at.x *= -1.0
			var mirror := _spawn(geo, anchor, label + "_Mirror", shape, at, dimensions, reflected, mat)
			fit = minf(fit, _fit(mirror, height, anchor.scale.y))
	return fit
