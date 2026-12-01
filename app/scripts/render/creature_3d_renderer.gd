extends RefCounted
## Godot 4.7 3D preview renderer for portable procedural creature projects.
## It consumes plain project data; geometry and materials are rebuilt from the
## saved construction definitions, never serialized as scene-node objects.
const Spec = preload("res://scripts/forge/creature_spec.gd")
const Morphology = preload("res://scripts/creature/creature_morphology.gd")
const TypedBlueprint = preload("res://scripts/creature/creature_blueprint.gd")

var container: SubViewportContainer
var viewport: SubViewport
var scene_root: Node3D
var habitat_root: Node3D
var habitat_props: Node3D
var habitat_floor: MeshInstance3D
var _habitat_id := ""
var orbit_pivot: Node3D
var camera: Camera3D
var animation_player: AnimationPlayer
var mesh_nodes: Array[MeshInstance3D] = []
var wireframe := false
var _dragging := false
var _life_profile: Dictionary = {}
var _life_state := "idle"
var _forced_sleep := false
var _mesh_cache: Dictionary = {}
var _wire_mesh_cache: Dictionary = {}
var _wireframe_material: StandardMaterial3D
var _material_cache: Dictionary = {}
var _blink_track_paths: Array[String] = []
var _morph_track_paths: Dictionary = {}


func create_canvas() -> SubViewportContainer:
	container = SubViewportContainer.new()
	container.name = "Creature3DViewport"
	container.custom_minimum_size = Vector2(560, 380)
	container.mouse_filter = Control.MOUSE_FILTER_STOP
	container.focus_mode = Control.FOCUS_ALL
	container.gui_input.connect(_on_canvas_input)
	container.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	container.size_flags_vertical = Control.SIZE_EXPAND_FILL
	container.stretch = true
	viewport = SubViewport.new()
	viewport.name = "CreatureSubViewport"
	viewport.size = Vector2i(900, 560)
	viewport.render_target_update_mode = SubViewport.UPDATE_WHEN_VISIBLE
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
	habitat_root = Node3D.new()
	habitat_root.name = "ReusableCreatureHabitat"
	scene_root.add_child(habitat_root)
	habitat_props = Node3D.new()
	habitat_props.name = "HabitatProps"
	habitat_root.add_child(habitat_props)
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
	habitat_floor = floor
	habitat_root.add_child(floor)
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
	habitat_root.add_child(grid)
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


func _on_canvas_input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var button := event as InputEventMouseButton
		if button.button_index == MOUSE_BUTTON_LEFT:
			_dragging = button.pressed
		elif button.pressed and button.button_index == MOUSE_BUTTON_WHEEL_UP:
			zoom(-0.45)
		elif button.pressed and button.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			zoom(0.45)
		if container != null:
			container.accept_event()
	elif event is InputEventMouseMotion and _dragging:
		orbit((event as InputEventMouseMotion).relative)
		if container != null:
			container.accept_event()


func _create_animation_player() -> void:
	animation_player = AnimationPlayer.new()
	animation_player.name = "LifeProjectionAnimator"
	scene_root.add_child(animation_player)
	var library := AnimationLibrary.new()
	library.add_animation("idle", _animation("idle", 2.4, true, [
		["position:y", [[0.0, 0.0], [0.6, 0.055], [1.2, 0.0], [1.8, -0.045], [2.4, 0.0]]],
		["rotation:z", [[0.0, 0.0], [1.2, 0.025], [2.4, 0.0]]],
	]))
	library.add_animation("sleep", _animation("sleep", 3.2, true, [
		["position:y", [[0.0, -0.10], [1.6, -0.08], [3.2, -0.10]]],
		["scale:y", [[0.0, 0.96], [1.6, 1.0], [3.2, 0.96]]],
	]))
	library.add_animation("hungry", _animation("hungry", 2.0, true, [
		["position:y", [[0.0, -0.06], [0.5, -0.13], [1.0, -0.06], [1.5, -0.13], [2.0, -0.06]]],
		["rotation:z", [[0.0, -0.035], [1.0, 0.035], [2.0, -0.035]]],
	]))
	library.add_animation("unwell", _animation("unwell", 2.8, true, [
		["position:y", [[0.0, -0.12], [1.4, -0.09], [2.8, -0.12]]],
		["rotation:z", [[0.0, -0.025], [1.4, 0.025], [2.8, -0.025]]],
	]))
	library.add_animation("curious", _animation("curious", 2.0, true, [
		["rotation:y", [[0.0, 0.0], [0.45, 0.16], [0.9, -0.08], [1.3, 0.0]]],
		["position:y", [[0.0, 0.0], [0.45, 0.08], [1.3, 0.0]]],
	]))
	library.add_animation("walk", _animation("walk", 1.0, false, [
		["position:x", [[0.0, -0.08], [0.5, 0.08], [1.0, -0.08]]],
		["rotation:z", [[0.0, -0.04], [0.5, 0.04], [1.0, -0.04]]],
	]))
	library.add_animation("feed", _animation("feed", 0.9, false, [
		["position:z", [[0.0, 0.0], [0.35, 0.18], [0.65, 0.08], [0.9, 0.0]]],
		["rotation:x", [[0.0, 0.0], [0.4, -0.10], [0.9, 0.0]]],
	]))
	library.add_animation("drink", _animation("drink", 0.9, false, [
		["position:z", [[0.0, 0.0], [0.35, 0.14], [0.7, 0.05], [0.9, 0.0]]],
		["rotation:x", [[0.0, 0.0], [0.4, -0.08], [0.9, 0.0]]],
	]))
	library.add_animation("interact", _animation("interact", 1.0, false, [
		["position:y", [[0.0, 0.0], [0.25, 0.16], [0.55, 0.0], [0.8, 0.10], [1.0, 0.0]]],
		["rotation:y", [[0.0, 0.0], [0.5, 0.18], [1.0, 0.0]]],
	]))
	library.add_animation("happy", _animation("happy", 1.2, false, [
		["position:y", [[0.0, 0.0], [0.3, 0.22], [0.6, 0.0], [0.9, 0.18], [1.2, 0.0]]],
		["scale:y", [[0.0, 1.0], [0.3, 1.06], [0.6, 1.0], [1.2, 1.0]]],
	]))
	library.add_animation("wake", _animation("wake", 0.8, false, [
		["position:y", [[0.0, -0.12], [0.35, 0.10], [0.8, 0.0]]],
		["scale:y", [[0.0, 0.96], [0.4, 1.05], [0.8, 1.0]]],
	]))
	animation_player.add_animation_library("", library)
	animation_player.animation_finished.connect(_on_life_animation_finished)


func _animation(animation_name: String, duration: float, looping: bool, tracks: Array) -> Animation:
	var animation := Animation.new()
	animation.resource_name = animation_name
	animation.length = duration
	animation.loop_mode = Animation.LOOP_LINEAR if looping else Animation.LOOP_NONE
	for track_definition in tracks:
		var track := animation.add_track(Animation.TYPE_VALUE)
		animation.track_set_path(track, NodePath("OrbitPivot/GeneratedCreature:" + str(track_definition[0])))
		for key in track_definition[1]:
			animation.track_insert_key(track, float(key[0]), key[1])
	return animation


func _on_life_animation_finished(animation_name: StringName) -> void:
	if str(animation_name) in ["feed", "drink", "interact", "happy", "wake", "curious", "walk"]:
		animation_player.play(_life_state)


static func _vector3(data: Variant, fallback: Vector3 = Vector3.ZERO) -> Vector3:
	if typeof(data) != TYPE_ARRAY or data.size() != 3:
		return fallback
	return Vector3(float(data[0]), float(data[1]), float(data[2]))


func _habitat_position(entry: Dictionary, environment: Dictionary) -> Vector3:
	var width := maxf(100.0, float(environment.get("width", 800.0)))
	var height := maxf(100.0, float(environment.get("height", 600.0)))
	return Vector3((float(entry.get("x", width * 0.5)) / width - 0.5) * 5.0, 0.0,
		(float(entry.get("y", height * 0.5)) / height - 0.5) * 4.0)


func set_habitat(environment: Dictionary, profile: Dictionary) -> void:
	if habitat_root == null:
		return
	var environment_id := str(environment.get("id", "default"))
	if environment_id != _habitat_id:
		_habitat_id = environment_id
		for child in habitat_props.get_children():
			habitat_props.remove_child(child)
			child.free()
		var conditions: Dictionary = environment.get("conditions", {})
		var light := clampf(float(conditions.get("light", 0.7)), 0.0, 1.0)
		var humidity := clampf(float(conditions.get("humidity", 0.5)), 0.0, 1.0)
		if habitat_floor != null and habitat_floor.material_override is StandardMaterial3D:
			var ground: StandardMaterial3D = habitat_floor.material_override
			ground.albedo_color = Color(0.07 + humidity * 0.035, 0.12 + light * 0.06, 0.16 + humidity * 0.04)
		var width := maxf(100.0, float(environment.get("width", 800.0)))
		var height := maxf(100.0, float(environment.get("height", 600.0)))
		var count := 0
		for surface in environment.get("surfaces", []):
			if typeof(surface) != TYPE_DICTIONARY or str(surface.get("kind", "")) != "water" or count >= 24:
				continue
			var water := MeshInstance3D.new()
			var plane := PlaneMesh.new()
			plane.size = Vector2(clampf(float(surface.get("width", 120.0)) / width * 10.0, 0.4, 8.0), clampf(float(surface.get("height", 100.0)) / height * 8.0, 0.4, 7.0))
			water.mesh = plane
			var water_material := StandardMaterial3D.new()
			water_material.albedo_color = Color(0.12, 0.48, 0.78, 0.78)
			water_material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			water_material.roughness = 0.22
			water.material_override = water_material
			var pos := _habitat_position(surface, environment)
			water.position = Vector3(pos.x, -1.22, pos.z)
			habitat_props.add_child(water)
			count += 1
		for obstacle in environment.get("obstacles", []):
			if typeof(obstacle) != TYPE_DICTIONARY or count >= 32:
				continue
			var rock := MeshInstance3D.new()
			var box := BoxMesh.new()
			box.size = Vector3(clampf(float(obstacle.get("width", 80.0)) / width * 4.0, 0.25, 2.0), 0.35, clampf(float(obstacle.get("height", 60.0)) / height * 3.0, 0.25, 1.5))
			rock.mesh = box
			rock.material_override = _habitat_material(Color("536675"), 0.92)
			var rock_pos := _habitat_position(obstacle, environment)
			rock.position = Vector3(rock_pos.x, -1.08, rock_pos.z)
			habitat_props.add_child(rock)
			count += 1
		for object in environment.get("objects", []):
			if typeof(object) != TYPE_DICTIONARY or count >= 40:
				continue
			var node := MeshInstance3D.new()
			var kind := str(object.get("kind", "decor"))
			if kind == "shelter":
				var shelter := BoxMesh.new()
				shelter.size = Vector3(0.68, 0.70, 0.68)
				node.mesh = shelter
			else:
				var orb := SphereMesh.new()
				orb.radius = 0.16
				orb.height = 0.32
				orb.radial_segments = 12
				orb.rings = 6
				node.mesh = orb
			var color := Color("9278ff")
			if kind == "food": color = Color("c6f36a")
			elif kind == "sensor": color = Color("39e6d0")
			elif kind == "shelter": color = Color("836849")
			node.material_override = _habitat_material(color, 0.6)
			var object_pos := _habitat_position(object, environment)
			node.position = Vector3(object_pos.x, -1.12, object_pos.z)
			habitat_props.add_child(node)
			count += 1
	var placement: Dictionary = profile.get("simulation", {}).get("position", {})
	var creature_pos := _habitat_position(placement, environment)
	if orbit_pivot != null:
		var placement_delta := creature_pos - orbit_pivot.position
		orbit_pivot.position = creature_pos
		if camera != null:
			camera.position += placement_delta
			if camera.is_inside_tree():
				camera.look_at(orbit_pivot.position)


func _habitat_material(color: Color, roughness: float) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = roughness
	return material


func render(project: Dictionary) -> Dictionary:
	var problem: String = Spec.validate_project(project)
	if not problem.is_empty():
		return {"error": problem, "mesh_count": 0}
	return _render_parts(str(project.creature_id), project.procedural.components, {}, false)


func render_creature(blueprint: Dictionary, profile: Dictionary) -> Dictionary:
	var projection: Dictionary = Morphology.build(blueprint)
	if not str(projection.get("error", "")).is_empty():
		return {"error": str(projection.error), "mesh_count": 0}
	return _render_parts(str(blueprint.id), projection.parts, profile, true)


func _render_parts(creature_id: String, parts: Array, profile: Dictionary, flat_coordinates: bool = false) -> Dictionary:
	if orbit_pivot == null:
		return {"error": "3D viewport is not initialized.", "mesh_count": 0}
	if animation_player != null:
		animation_player.stop()
	for child in orbit_pivot.get_children():
		orbit_pivot.remove_child(child)
		child.free()
	mesh_nodes.clear()
	orbit_pivot.position = Vector3.ZERO
	orbit_pivot.rotation = Vector3.ZERO
	var creature := Node3D.new()
	creature.name = "GeneratedCreature"
	creature.set_meta("creature_id", creature_id)
	orbit_pivot.add_child(creature)
	var nodes_by_id: Dictionary = {}
	for definition in parts:
		if typeof(definition) != TYPE_DICTIONARY:
			continue
		var mesh_instance := MeshInstance3D.new()
		mesh_instance.name = "Part_%s" % str(definition.get("id", "part")).substr(0, 8)
		mesh_instance.set_meta("component_id", str(definition.get("id", "")))
		mesh_instance.set_meta("component_name", str(definition.get("name", "Part")))
		mesh_instance.mesh = _mesh_for(definition)
		mesh_instance.material_override = _material_for(definition)
		mesh_instance.position = _vector3(definition.get("position", []))
		mesh_instance.rotation_degrees = _vector3(definition.get("rotation_degrees", []))
		mesh_instance.scale = _vector3(definition.get("scale", []), Vector3.ONE)
		mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		var parent_id: String = str(definition.get("parent_id", ""))
		if flat_coordinates:
			# Typed morphology coordinates are authored in creature-root space;
			# sibling parts avoid inheriting the body's shape scale.
			mesh_instance.set_meta("parent_component_id", parent_id)
			creature.add_child(mesh_instance)
		else:
			var parent: Node3D = nodes_by_id.get(parent_id, creature) as Node3D
			if parent == null: parent = creature
			parent.add_child(mesh_instance)
		nodes_by_id[str(definition.get("id", ""))] = mesh_instance
		mesh_nodes.append(mesh_instance)
		_apply_wireframe(mesh_instance)
	_configure_eye_blinks()
	_configure_limb_motion()
	_life_profile = profile.duplicate(true)
	_forced_sleep = false
	_update_life_state(profile)
	return {"error": "", "creature_id": creature_id, "mesh_count": mesh_nodes.size(), "animation": _life_state}


func _configure_eye_blinks() -> void:
	if animation_player == null or not animation_player.has_animation("idle") or not scene_root.is_inside_tree():
		return
	var idle: Animation = animation_player.get_animation("idle")
	for track_index in range(idle.get_track_count() - 1, -1, -1):
		if _blink_track_paths.has(str(idle.track_get_path(track_index))):
			idle.remove_track(track_index)
	_blink_track_paths.clear()
	for mesh_instance in mesh_nodes:
		if not str(mesh_instance.get_meta("component_name", "")).begins_with("Eye "):
			continue
		var node_path := str(scene_root.get_path_to(mesh_instance)) + ":scale:y"
		var track := idle.add_track(Animation.TYPE_VALUE)
		idle.track_set_path(track, NodePath(node_path))
		var open_scale := mesh_instance.scale.y
		idle.track_insert_key(track, 0.0, open_scale)
		idle.track_insert_key(track, 1.62, open_scale)
		idle.track_insert_key(track, 1.68, open_scale * 0.12)
		idle.track_insert_key(track, 1.74, open_scale)
		idle.track_insert_key(track, 2.4, open_scale)
		_blink_track_paths.append(node_path)


func _configure_limb_motion() -> void:
	if animation_player == null or not scene_root.is_inside_tree():
		return
	for animation_name in ["idle", "walk"]:
		if not animation_player.has_animation(animation_name):
			continue
		var animation: Animation = animation_player.get_animation(animation_name)
		var old_paths: Array = _morph_track_paths.get(animation_name, [])
		for track_index in range(animation.get_track_count() - 1, -1, -1):
			if old_paths.has(str(animation.track_get_path(track_index))):
				animation.remove_track(track_index)
		var new_paths: Array[String] = []
		for mesh_instance in mesh_nodes:
			var name := str(mesh_instance.get_meta("component_name", ""))
			var animate_leg: bool = animation_name == "walk" and name.begins_with("Leg ")
			var animate_wing: bool = animation_name == "walk" and name.begins_with("Wing ")
			var animate_tail: bool = name.begins_with("Tail") and animation_name in ["idle", "walk"]
			if not animate_leg and not animate_wing and not animate_tail:
				continue
			var node_path := str(scene_root.get_path_to(mesh_instance)) + ":rotation:z"
			var track := animation.add_track(Animation.TYPE_VALUE)
			animation.track_set_path(track, NodePath(node_path))
			var rest_angle := mesh_instance.rotation.z
			var amplitude := 0.24 if animate_leg or animate_wing else 0.12
			if animation_name == "idle": amplitude = 0.055
			animation.track_insert_key(track, 0.0, rest_angle)
			animation.track_insert_key(track, animation.length * 0.25, rest_angle + amplitude)
			animation.track_insert_key(track, animation.length * 0.5, rest_angle)
			animation.track_insert_key(track, animation.length * 0.75, rest_angle - amplitude)
			animation.track_insert_key(track, animation.length, rest_angle)
			new_paths.append(node_path)
		_morph_track_paths[animation_name] = new_paths


func _update_life_state(profile: Dictionary) -> void:
	var next_state := "idle"
	var identity: Dictionary = profile.get("identity", {})
	var attributes: Dictionary = identity.get("attributes", {})
	_forced_sleep = _forced_sleep or bool(attributes.get("owner_sleep_requested", false))
	if _forced_sleep:
		next_state = "sleep"
	elif typeof(profile.get("simulation")) == TYPE_DICTIONARY and typeof(profile.simulation.get("needs")) == TYPE_DICTIONARY:
		var needs: Dictionary = profile.simulation.needs
		var development: Dictionary = profile.get("development", {})
		if float(development.get("health", 1.0)) < 0.35 or float(development.get("thirst", 0.0)) > 0.9:
			next_state = "unwell"
		elif float(needs.get("hunger", 0.0)) >= 0.78:
			next_state = "hungry"
		elif float(needs.get("energy", 1.0)) < 0.22 or float(needs.get("rest", 1.0)) < 0.18:
			next_state = "sleep"
		elif float(needs.get("curiosity", 0.0)) >= 0.82:
			next_state = "curious"
		elif float(development.get("mood", 0.5)) >= 0.78:
			next_state = "happy"
	var changed := next_state != _life_state
	_life_state = next_state
	if animation_player != null and animation_player.has_animation(next_state):
		if changed or animation_player.current_animation != next_state:
			animation_player.play(next_state)


func update_life_state(profile: Dictionary) -> void:
	_life_profile = profile.duplicate(true)
	_update_life_state(profile)


func play_action(action: String) -> void:
	if animation_player == null or not animation_player.has_animation(action):
		return
	if (_forced_sleep or _life_state == "sleep") and action not in ["wake"]:
		return
	animation_player.play(action)


func clear_creature() -> void:
	if animation_player != null:
		animation_player.stop()
	if orbit_pivot != null:
		for child in orbit_pivot.get_children():
			orbit_pivot.remove_child(child)
			child.free()
	mesh_nodes.clear()
	_life_profile.clear()
	_life_state = "idle"
	_forced_sleep = false


func request_sleep() -> void:
	_forced_sleep = true
	_life_state = "sleep"
	if animation_player != null:
		animation_player.play("sleep")


func wake() -> void:
	if not _forced_sleep:
		return
	_forced_sleep = false
	if not _life_profile.is_empty():
		_update_life_state(_life_profile)
	if animation_player != null:
		animation_player.play("wake")


func _mesh_for(definition: Dictionary) -> Mesh:
	var kind := str(definition.get("mesh_kind", "ellipsoid"))
	var cache_key := kind + ":" + JSON.stringify(definition.get("shape_points", []))
	if _mesh_cache.has(cache_key):
		return _mesh_cache[cache_key]
	var mesh: Mesh
	if kind == "fin" or kind == "custom_prism":
		mesh = _extruded_profile(definition.get("shape_points", []))
	elif kind == "crystal":
		mesh = _octahedron()
	elif kind == "capsule":
		var capsule := CapsuleMesh.new()
		capsule.radius = 0.3
		capsule.height = 1.0
		mesh = capsule
	else:
		var sphere := SphereMesh.new()
		sphere.radius = 0.5
		sphere.height = 1.0
		sphere.radial_segments = 18
		sphere.rings = 10
		mesh = sphere
	if _mesh_cache.size() >= 64:
		_mesh_cache.clear()
	_mesh_cache[cache_key] = mesh
	return mesh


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
	var parameters: Dictionary = definition.get("material", {})
	var color_value := str(definition.get("color", "#39e6d0"))
	var cache_key := color_value + ":" + JSON.stringify(parameters)
	if _material_cache.has(cache_key):
		return _material_cache[cache_key]
	var material := StandardMaterial3D.new()
	material.albedo_color = Color.from_string(color_value, Color("39e6d0"))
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
		material.emission = Color.from_string(color_value, Color("39e6d0"))
		material.emission_energy_multiplier = emission_strength
	if _material_cache.size() >= 192:
		_material_cache.clear()
	_material_cache[cache_key] = material
	return material


func _wireframe_mesh(source: Mesh) -> Mesh:
	var cache_key := str(source.get_instance_id())
	if _wire_mesh_cache.has(cache_key):
		return _wire_mesh_cache[cache_key]
	var line_mesh := ImmediateMesh.new()
	for surface_index in range(source.get_surface_count()):
		var arrays: Array = source.surface_get_arrays(surface_index)
		if arrays.size() <= Mesh.ARRAY_VERTEX:
			continue
		var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var indices := PackedInt32Array()
		if arrays.size() > Mesh.ARRAY_INDEX and typeof(arrays[Mesh.ARRAY_INDEX]) == TYPE_PACKED_INT32_ARRAY:
			indices = arrays[Mesh.ARRAY_INDEX]
		line_mesh.surface_begin(Mesh.PRIMITIVE_LINES)
		if indices.is_empty():
			for vertex_index in range(0, vertices.size() - 2, 3):
				line_mesh.surface_add_vertex(vertices[vertex_index])
				line_mesh.surface_add_vertex(vertices[vertex_index + 1])
				line_mesh.surface_add_vertex(vertices[vertex_index + 1])
				line_mesh.surface_add_vertex(vertices[vertex_index + 2])
				line_mesh.surface_add_vertex(vertices[vertex_index + 2])
				line_mesh.surface_add_vertex(vertices[vertex_index])
		else:
			for index in range(0, indices.size() - 2, 3):
				var a: Vector3 = vertices[indices[index]]
				var b: Vector3 = vertices[indices[index + 1]]
				var c: Vector3 = vertices[indices[index + 2]]
				line_mesh.surface_add_vertex(a)
				line_mesh.surface_add_vertex(b)
				line_mesh.surface_add_vertex(b)
				line_mesh.surface_add_vertex(c)
				line_mesh.surface_add_vertex(c)
				line_mesh.surface_add_vertex(a)
		line_mesh.surface_end()
	if _wire_mesh_cache.size() >= 64:
		_wire_mesh_cache.clear()
	_wire_mesh_cache[cache_key] = line_mesh
	return line_mesh


func _apply_wireframe(mesh_instance: MeshInstance3D) -> void:
	var overlay := mesh_instance.get_node_or_null("WireframeEdges") as MeshInstance3D
	if not wireframe:
		if overlay != null:
			mesh_instance.remove_child(overlay)
			overlay.free()
		return
	if mesh_instance.mesh == null:
		return
	if _wireframe_material == null:
		_wireframe_material = StandardMaterial3D.new()
		_wireframe_material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		_wireframe_material.albedo_color = Color("39e6d0")
		_wireframe_material.cull_mode = BaseMaterial3D.CULL_DISABLED
	if overlay == null:
		overlay = MeshInstance3D.new()
		overlay.name = "WireframeEdges"
		overlay.mesh = _wireframe_mesh(mesh_instance.mesh)
		overlay.material_override = _wireframe_material
		overlay.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mesh_instance.add_child(overlay)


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
	_mesh_cache.clear()
	_wire_mesh_cache.clear()
	_wireframe_material = null
	_material_cache.clear()
	_life_profile.clear()
