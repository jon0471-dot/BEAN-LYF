extends RefCounted
## Reusable UV-mapped superellipsoids and a deformable mouth. Dimensions are radii.

var _primitives := {}
var _materials := {}


func surface(color: Color, roughness := 0.54, metal := 0.0, glow := 0.0) -> StandardMaterial3D:
	var key := [color, roughness, metal, glow]
	if not _materials.has(key):
		var mat := StandardMaterial3D.new()
		mat.albedo_color = color
		mat.vertex_color_use_as_albedo = true
		mat.roughness = roughness
		mat.metallic = metal
		if glow > 0.0:
			mat.emission_enabled = true
			mat.emission = color
			mat.emission_energy_multiplier = glow
		_materials[key] = mat
	return _materials[key]


func part(parent: Node3D, label: String, at: Vector3, size: Vector3,
		mat: Material, power := 1.0, taper := 0.0, detail := 20) -> MeshInstance3D:
	var key := [power, taper, detail]
	if not _primitives.has(key):
		_primitives[key] = _sculpt(power, taper, detail)
	var node := MeshInstance3D.new()
	node.name = label
	node.mesh = _primitives[key]
	node.material_override = mat
	node.position = at
	node.scale = size
	parent.add_child(node, true)
	return node


static func _signed_pow(n: float, exponent: float) -> float:
	return signf(n) * pow(absf(n), exponent)


static func _sculpt(power: float, taper: float, segments: int) -> ArrayMesh:
	var points := PackedVector3Array()
	var normals := PackedVector3Array()
	var uvs := PackedVector2Array()
	var shading := PackedColorArray()
	var triangles := PackedInt32Array()
	var rows := segments / 2
	var stride := segments + 1
	var q := 2.0 / power - 1.0
	for row in range(rows + 1):
		var v := float(row) / rows
		var angle := PI * (v - 0.5)
		var y := _signed_pow(sin(angle), power)
		var radius := pow(maxf(0.0, cos(angle)), power)
		var width := 1.0 - taper * y
		var shade := smoothstep(-1.0, 0.88, y)
		var tint := Color(0.66, 0.71, 0.82).lerp(Color.WHITE, 0.15 + 0.85 * shade)
		for col in range(stride):
			var u := float(col) / segments
			var lon := TAU * (u - 0.5)
			var x := radius * _signed_pow(sin(lon), power)
			var z := radius * _signed_pow(cos(lon), power)
			# Gradient of the implicit surface, including the taper Jacobian.
			var nx := _signed_pow(x, q) / width
			var nz := _signed_pow(z, q) / width
			var ny := _signed_pow(y, q) + taper * (x * nx + z * nz)
			points.append(Vector3(x * width, y, z * width))
			normals.append(Vector3(nx, ny, nz).normalized())
			uvs.append(Vector2(u, 1.0 - v))
			shading.append(tint)
			if col < segments and row < rows:
				var i := row * stride + col
				if row > 0:
					triangles.append_array([i, i + stride, i + 1])
				if row < rows - 1:
					triangles.append_array([i + 1, i + stride, i + stride + 1])
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = points
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_COLOR] = shading
	arrays[Mesh.ARRAY_INDEX] = triangles
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


static func _lips(open: float, frown: float, front: Callable) -> Array:
	var points := PackedVector3Array()
	var normals := PackedVector3Array()
	var triangles := PackedInt32Array()
	var colors := PackedColorArray()
	const STEPS := 8
	for i in range(33):
		var t := (i - 16) / 16.0
		var x := t * (0.20 - 0.058 * open)
		var arc := (0.086 - frown * 0.154) * (t * t - 0.48)
		var profile := sqrt(maxf(0.0, 1.0 - t * t))
		for j in range(STEPS + 1):
			var side := j * 2.0 / STEPS - 1.0
			var y := -0.279 + arc + side * (0.025 + 0.093 * open) * profile - 0.047 * open
			var z: float = front.call(x, y)
			points.append(Vector3(x, y, z + 0.026))
			normals.append(Vector3(x, y, 1.0).normalized())
			var tongue := 1.0 - smoothstep(0.70, 0.88, Vector2(t * 1.1, side + 1.25).length())
			colors.append(Color("#201b32").lerp(Color("#ea7781"), tongue).srgb_to_linear())
			if i < 32 and j < STEPS:
				var k := i * (STEPS + 1) + j
				var next := k + STEPS + 1
				triangles.append_array([k, k + 1, next, next, k + 1, next + 1])
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = points
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = triangles
	arrays[Mesh.ARRAY_COLOR] = colors
	return arrays


func mouth(parent: Node3D, mat: Material, front: Callable) -> MeshInstance3D:
	var mesh := ArrayMesh.new()
	mesh.blend_shape_mode = Mesh.BLEND_SHAPE_MODE_RELATIVE
	var rest := _lips(0.0, 0.0, front)
	var shapes: Array[Array] = []
	for label in ["Open", "Frown"]:
		mesh.add_blend_shape(label)
		var pose := _lips(float(label == "Open"), float(label == "Frown"), front)
		pose[Mesh.ARRAY_INDEX] = null
		pose[Mesh.ARRAY_COLOR] = null
		for attr in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL]:
			var delta: PackedVector3Array = pose[attr]
			for i in range(delta.size()):
				delta[i] -= rest[attr][i]
			pose[attr] = delta
		shapes.append(pose)
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, rest, shapes)
	var node := MeshInstance3D.new()
	node.name = "Mouth"
	node.mesh = mesh
	node.material_override = mat
	parent.add_child(node)
	return node
