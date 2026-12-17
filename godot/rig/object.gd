extends Node3D
## Object jobs have one origin. Each child is an actual requested mesh.
const Geometry := preload("res://rig/geometry.gd")
const Parts := preload("res://rig/parts.gd")

var valid := false
var half_height := 0.0
var radius := 0.0
var _geo := Geometry.new()


func build(spec: Dictionary) -> void:
	valid = false
	for old in get_children():
		old.free()
	var raw = spec.get("parts")
	if not raw is Array or raw.is_empty() or raw.size() > Parts.LIMIT:
		return
	var palette := {"color": Color("#73dec4"), "accent": Color("#ffac59"),
		"belly": Color("#fff3d9"), "eyes": Color("#18445a")}
	for field in palette:
		var value = spec.get(field)
		if value is String and value.length() == 7 and value.begins_with("#") and Color.html_is_valid(value):
			palette[field] = Color.html(value)
	for i in range(raw.size()):
		if not raw[i] is Dictionary:
			return
		var item: Dictionary = raw[i]
		if not item.get("shape") is String or item.shape.to_lower() not in Parts.SHAPES:
			return
		var shape: String = item.shape.to_lower()
		var at := Parts._vector(item.get("position"), -1.8, 1.8)
		var dimensions := Parts._vector(item.get("size"), 0.03, 2.4)
		var angles := Parts._vector(item.get("rotation", [0, 0, 0]), -360, 360)
		if not at.is_finite() or not dimensions.is_finite() or not angles.is_finite():
			return
		var material := _geo.surface(Parts._tint(item.get("color"), palette), 0.43)
		var label := "Part%02d_" % i
		if item.get("name") is String:
			label += item.name.left(28).strip_edges().validate_node_name().replace(" ", "_")
		else:
			label += shape
		Parts._spawn(_geo, self, label, shape, at, dimensions, angles, material)
		var reflected := Vector3(angles.x, -angles.y, -angles.z)
		if item.get("mirror") is bool and item.mirror and (not is_zero_approx(at.x) or angles != reflected):
			at.x *= -1.0
			Parts._spawn(_geo, self, label + "_Mirror", shape, at, dimensions, reflected, material)
	_center_and_fit()
	valid = true


func _center_and_fit() -> void:
	var bounds := AABB()
	for mesh: MeshInstance3D in get_children():
		var box := mesh.transform * mesh.get_aabb()
		bounds = box if mesh.get_index() == 0 else bounds.merge(box)
	# Center the *whole* assembly, preserving negative offsets and relative scales.
	# Bound the swept radius of real vertices so a long diagonal fits at every yaw.
	var center := bounds.get_center()
	radius = 0.0
	for mesh: MeshInstance3D in get_children():
		mesh.position -= center
		var points: PackedVector3Array = mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
		for vertex in points:
			var p := mesh.transform * vertex
			radius = maxf(radius, Vector2(p.x, p.z).length())
	half_height = bounds.size.y * 0.5
	var fit := 1.91 / maxf(radius, half_height + 0.075 * radius)
	scale = Vector3.ONE * fit
	radius *= fit
	half_height *= fit


func export_glb(path: String) -> Error:
	if not valid or path.get_extension().to_lower() != "glb":
		return ERR_INVALID_PARAMETER
	var doc := GLTFDocument.new()
	var state := GLTFState.new()
	var status := doc.append_from_scene(self, state)
	if status != OK:
		return status
	return doc.write_to_filesystem(state, path)
