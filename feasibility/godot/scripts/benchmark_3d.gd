extends Node3D
## Independent rendering workload; not the later shared-world 3D implementation.

var actors: Array[MeshInstance3D] = []
var elapsed := 0.0

func _ready() -> void:
	var camera := Camera3D.new()
	camera.position = Vector3(0, 12, 18)
	camera.rotation_degrees = Vector3(-30, 0, 0)
	add_child(camera)
	camera.current = true
	var light := DirectionalLight3D.new()
	light.rotation_degrees = Vector3(-55, -30, 0)
	add_child(light)
	_add_box(Vector3(0, -0.25, 0), Vector3(18, 0.5, 10), Color(0.18, 0.23, 0.30))
	for i in range(12):
		_add_box(Vector3(-6 + (i % 4) * 4, 0.5, -3 + int(i / 4) * 3), Vector3(0.7, 1, 0.7), Color(0.34, 0.4, 0.48))
	for i in range(3):
		var mesh := MeshInstance3D.new()
		mesh.mesh = SphereMesh.new()
		mesh.material_override = _material(Color(0.22, 0.9, 0.8))
		add_child(mesh)
		actors.append(mesh)

func _physics_process(delta: float) -> void:
	elapsed += delta
	for i in range(actors.size()):
		actors[i].position = Vector3(-5 + i * 5 + 0.7 * sin(elapsed + i), 1, 0.7 * cos(elapsed + i))

func _add_box(at: Vector3, size: Vector3, color: Color) -> void:
	var instance := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	instance.mesh = box
	instance.material_override = _material(color)
	instance.position = at
	add_child(instance)

func _material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	return material
