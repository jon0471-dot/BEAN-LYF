extends RefCounted
## Godot 4.7 3D preview renderer for portable procedural creature projects.
## It consumes plain project data; geometry and materials are rebuilt from the
## saved construction definitions, never serialized as scene-node objects.
const Spec = preload("res://scripts/forge/creature_spec.gd")

var container: SubViewportContainer
var viewport: SubViewport
var scene_root: Node3D
var orbit_pivot: Node3D
var camera: Camera3D
var animation_player: AnimationPlayer
var mesh_nodes: Array[MeshInstance3D] = []
var wireframe := false


func create_canvas() -> SubViewportContainer:
	container = SubViewportContainer.new()
	container.name = "Creature3DViewport"
	container.custom_minimum_size = Vector2(560, 380)
	container.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	container.size_flags_vertical = Control.SIZE_EXPAND_FILL
	container.stretch = true
	viewport = SubViewport.new()
	viewport.name = "CreatureSubViewport"
	viewport.size = Vector2i(900, 560)
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	container.add_child(viewport)
	scene_root = Node3D.new()
	scene_root.name = "CreaturePreviewRoot"
	viewport.add_child(scene_root)
	var environment_node := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color("080d16")
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color("9bb8c8")
	environment.ambient_light_energy = 0.55
	environment_node.environment = environment
	scene_root.add_child(environment_node)
	var key_light := DirectionalLight3D.new()
	key_light.name = "KeyLight"
	key_light.rotation_degrees = Vector3(-32.0, -24.0, 0.0)
	key_light.light_energy = 1.6
	scene_root.add_child(key_light)
	var fill_light := OmniLight3D.new()
	fill_light.name = "FillLight"
	fill_light.position = Vector3(2.0, 1.2, 2.5)
	fill_light.light_energy = 1.1
	fill_light.omni_range = 8.0
	scene_root.add_child(fill_light)
	var floor := MeshInstance3D.new()
	floor.name = "PreviewGridFloor"
	var plane := PlaneMesh.new()
	plane.size = Vector2(12.0, 12.0)
	floor.mesh = plane
	floor.position = Vector3(0.0, -1.3, 0.0)
	var floor_material := StandardMaterial3D.new()
	floor_material.albedo_color = Color("142231")
	floor_material.roughness = 0.95
	floor.material_override = floor_material
	scene_root.add_child(floor)
	var grid := MeshInstance3D.new()
	grid.name = "PreviewGridLines"
	var grid_mesh := ImmediateMesh.new()
	grid_mesh.surface_begin(Mesh.PRIMITIVE_LINES)
	for i in range(-10, 11):
		var coordinate := float(i) * 0.5
		grid_mesh.surface_add_vertex(Vector3(coordinate, -1.285, -5.0))
		grid_mesh.surface_add_vertex(Vector3(coordinate, -1.285, 5.0))
		grid_mesh.surface_add_vertex(Vector3(-5.0, -1.285, coordinate))
		grid_mesh.surface_add_vertex(Vector3(5.0, -1.285, coordinate))
	grid_mesh.surface_end()
	grid.mesh = grid_mesh
	var grid_material := StandardMaterial3D.new()
	grid_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	grid_material.albedo_color = Color(0.22, 0.42, 0.48, 0.42)
	grid_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	grid.material_override = grid_material
	scene_root.add_child(grid)
	orbit_pivot = Node3D.new()
	orbit_pivot.name = "OrbitPivot"
	scene_root.add_child(orbit_pivot)
	camera = Camera3D.new()
	camera.name = "PreviewCamera"
	camera.position = Vector3(0.0, 0.0, 5.8)
	camera.current = true
	camera.fov = 42.0
	# The preview is assembled before it joins the scene tree. Its default -Z
	# forward already points from this positive-Z position toward the origin.
	scene_root.add_child(camera)
	_create_animation_player()
	return container


func _create_animation_player() -> void:
	animation_player = AnimationPlayer.new()
	animation_player.name = "ProceduralAnimationPlayer"
	scene_root.add_child(animation_player)
	var animation := Animation.new()
	animation.resource_name = "idle"
	animation.length = 2.4
	animation.loop_mode = Animation.LOOP_LINEAR
	var bob_track: int = animation.add_track(Animation.TYPE_VALUE)
	animation.track_set_path(bob_track, NodePath("OrbitPivot/GeneratedCreature:position:y"))
	animation.track_insert_key(bob_track, 0.0, 0.0)
	animation.track_insert_key(bob_track, 0.6, 0.07)
	animation.track_insert_key(bob_track, 1.2, 0.0)
	animation.track_insert_key(bob_track, 1.8, -0.07)
	animation.track_insert_key(bob_track, 2.4, 0.0)
	var sway_track: int = animation.add_track(Animation.TYPE_VALUE)
	animation.track_set_path(sway_track, NodePath("OrbitPivot/GeneratedCreature:rotation:z"))
	animation.track_insert_key(sway_track, 0.0, 0.0)
	animation.track_insert_key(sway_track, 1.2, deg_to_rad(2.0))
	animation.track_insert_key(sway_track, 2.4, 0.0)
	var library := AnimationLibrary.new()
	library.add_animation("idle", animation)
	animation_player.add_animation_library("", library)


static func _vector3(data: Array, fallback: Vector3 = Vector3.ZERO) -> Vector3:
	if data.size() != 3:
		return fallback
	return Vector3(float(data[0]), float(data[1]), float(data[2]))


func render(project: Dictionary) -> Dictionary:
	var problem: String = Spec.validate_project(project)
	if not problem.is_empty():
		return {"error": problem, "mesh_count": 0}
	if orbit_pivot == null:
		return {"error": "3D viewport is not initialized.", "mesh_count": 0}
	for child in orbit_pivot.get_children():
		child.queue_free()
	mesh_nodes.clear()
	var creature := Node3D.new()
	creature.name = "GeneratedCreature"
	creature.set_meta("creature_id", project.creature_id)
	orbit_pivot.add_child(creature)
	var nodes_by_id: Dictionary = {}
	for definition in project.procedural.components:
		var mesh_instance := MeshInstance3D.new()
		mesh_instance.name = "Part_%s" % str(definition.id).substr(0, 8)
		mesh_instance.set_meta("component_id", definition.id)
		mesh_instance.set_meta("component_name", definition.name)
		mesh_instance.mesh = _mesh_for(definition)
		mesh_instance.material_override = _material_for(definition)
		mesh_instance.position = _vector3(definition.position)
		mesh_instance.rotation_degrees = _vector3(definition.rotation_degrees)
		mesh_instance.scale = _vector3(definition.scale, Vector3.ONE)
		mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		var parent_id: String = str(definition.get("parent_id", ""))
		var parent: Node3D = nodes_by_id.get(parent_id, creature) as Node3D
		if parent == null:
			parent = creature
		parent.add_child(mesh_instance)
		nodes_by_id[definition.id] = mesh_instance
		mesh_nodes.append(mesh_instance)
		_apply_wireframe(mesh_instance)
	if animation_player != null:
		animation_player.stop()
		animation_player.play("idle")
	return {"error": "", "mesh_count": mesh_nodes.size(), "animation": "idle"}


func _mesh_for(definition: Dictionary) -> Mesh:
	var kind: String = str(definition.mesh_kind)
	if kind == "fin" or kind == "custom_prism":
		return _extruded_profile(definition.get("shape_points", []))
	if kind == "crystal":
		return _octahedron()
	if kind == "capsule":
		var capsule := CapsuleMesh.new()
		capsule.radius = 0.3
		capsule.height = 1.0
		return capsule
	var sphere := SphereMesh.new()
	sphere.radius = 0.5
	sphere.height = 1.0
	sphere.radial_segments = 24
	sphere.rings = 12
	return sphere


func _extruded_profile(custom_points: Array) -> ArrayMesh:
	var profile := PackedVector2Array()
	if custom_points.size() >= 3 and custom_points.size() <= 32:
		for point in custom_points:
			if typeof(point) == TYPE_ARRAY and point.size() == 2:
				profile.append(Vector2(float(point[0]), float(point[1])))
	if profile.size() < 3:
		profile = PackedVector2Array(
			[
				Vector2(-0.48, -0.22),
				Vector2(0.50, -0.04),
				Vector2(0.34, 0.12),
				Vector2(-0.12, 0.48),
			]
		)
	var indices: PackedInt32Array = Geometry2D.triangulate_polygon(profile)
	var tool := SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(0, indices.size(), 3):
		var a: Vector2 = profile[indices[i]]
		var b: Vector2 = profile[indices[i + 1]]
		var c: Vector2 = profile[indices[i + 2]]
		_add_triangle(
			tool, Vector3(a.x, a.y, 0.035), Vector3(b.x, b.y, 0.035), Vector3(c.x, c.y, 0.035)
		)
		_add_triangle(
			tool, Vector3(c.x, c.y, -0.035), Vector3(b.x, b.y, -0.035), Vector3(a.x, a.y, -0.035)
		)
	for i in range(profile.size()):
		var a: Vector2 = profile[i]
		var b: Vector2 = profile[(i + 1) % profile.size()]
		var front_a := Vector3(a.x, a.y, 0.035)
		var front_b := Vector3(b.x, b.y, 0.035)
		var back_a := Vector3(a.x, a.y, -0.035)
		var back_b := Vector3(b.x, b.y, -0.035)
		_add_triangle(tool, front_a, back_a, front_b)
		_add_triangle(tool, front_b, back_a, back_b)
	tool.generate_normals()
	return tool.commit()


func _add_triangle(tool: SurfaceTool, a: Vector3, b: Vector3, c: Vector3) -> void:
	tool.add_vertex(a)
	tool.add_vertex(b)
	tool.add_vertex(c)


func _octahedron() -> ArrayMesh:
	var points: Array[Vector3] = [
		Vector3(0.0, 0.5, 0.0),
		Vector3(0.5, 0.0, 0.0),
		Vector3(0.0, 0.0, 0.5),
		Vector3(-0.5, 0.0, 0.0),
		Vector3(0.0, 0.0, -0.5),
		Vector3(0.0, -0.5, 0.0),
	]
	var faces: Array[PackedInt32Array] = [
		PackedInt32Array([0, 1, 2]),
		PackedInt32Array([0, 2, 3]),
		PackedInt32Array([0, 3, 4]),
		PackedInt32Array([0, 4, 1]),
		PackedInt32Array([5, 2, 1]),
		PackedInt32Array([5, 3, 2]),
		PackedInt32Array([5, 4, 3]),
		PackedInt32Array([5, 1, 4]),
	]
	var tool := SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	for face in faces:
		_add_triangle(tool, points[face[0]], points[face[1]], points[face[2]])
	tool.generate_normals()
	return tool.commit()


func _material_for(definition: Dictionary) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = Color.from_string(str(definition.color), Color("39e6d0"))
	var parameters: Dictionary = definition.get("material", {})
	material.roughness = clampf(float(parameters.get("roughness", 0.42)), 0.0, 1.0)
	material.metallic = clampf(float(parameters.get("metallic", 0.0)), 0.0, 1.0)
	var alpha := clampf(float(parameters.get("alpha", 1.0)), 0.0, 1.0)
	var color := material.albedo_color
	color.a = alpha
	material.albedo_color = color
	if alpha < 0.999:
		material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		material.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	material.cull_mode = BaseMaterial3D.CULL_DISABLED
	var emission_strength := maxf(0.0, float(parameters.get("emission", 0.0)))
	if emission_strength > 0.0:
		material.emission_enabled = true
		material.emission = Color.from_string(str(definition.color), Color("39e6d0"))
		material.emission_energy_multiplier = emission_strength
	return material


func _apply_wireframe(mesh_instance: MeshInstance3D) -> void:
	if not wireframe:
		mesh_instance.material_overlay = null
		return
	var overlay := StandardMaterial3D.new()
	overlay.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	overlay.albedo_color = Color("39e6d0")
	overlay.wireframe = true
	overlay.cull_mode = BaseMaterial3D.CULL_DISABLED
	mesh_instance.material_overlay = overlay


func set_wireframe(enabled: bool) -> void:
	wireframe = enabled
	for mesh_instance in mesh_nodes:
		if is_instance_valid(mesh_instance):
			_apply_wireframe(mesh_instance)


func set_playing(enabled: bool) -> void:
	if animation_player == null:
		return
	if enabled:
		animation_player.play("idle")
	else:
		animation_player.pause()


func seek_animation(seconds: float) -> void:
	if animation_player != null:
		if animation_player.current_animation != "idle":
			animation_player.play("idle")
		animation_player.seek(clampf(seconds, 0.0, 2.4), true)


func orbit(delta: Vector2) -> void:
	if orbit_pivot != null:
		orbit_pivot.rotate_y(-delta.x * 0.008)
		orbit_pivot.rotate_x(-delta.y * 0.008)
		orbit_pivot.rotation.x = clampf(orbit_pivot.rotation.x, -0.85, 0.85)


func zoom(amount: float) -> void:
	if camera != null:
		camera.position.z = clampf(camera.position.z + amount, 2.8, 10.0)


func dispose() -> void:
	if container != null:
		container.queue_free()
	container = null
	viewport = null
	scene_root = null
	orbit_pivot = null
	camera = null
	animation_player = null
	mesh_nodes.clear()
