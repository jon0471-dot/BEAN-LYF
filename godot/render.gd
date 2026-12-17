extends SceneTree
## Standalone render worker. The parent process owns a private job directory.
const Rig := preload("res://rig.gd")
const ObjectModel := preload("res://rig/object.gd")


func _initialize() -> void:
	_run.call_deferred()


func _fail(reason: String) -> void:
	printerr(reason)
	quit(1)


func _light(parent: Node, angles: Vector3, tint: Color, energy: float) -> void:
	var lamp := DirectionalLight3D.new()
	lamp.rotation_degrees = angles
	lamp.light_color = tint
	lamp.light_energy = energy
	parent.add_child(lamp)


func _stage(size: int, transparent: bool) -> SubViewport:
	var view := SubViewport.new()
	view.size = Vector2i(size, size)
	view.own_world_3d = true
	view.transparent_bg = transparent
	view.msaa_3d = Viewport.MSAA_4X
	view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	root.add_child(view)
	var world := WorldEnvironment.new()
	var env := Environment.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#e7ebff")
	env.ambient_light_energy = 0.58
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("#e9e5d9")
	world.environment = env
	view.add_child(world)
	_light(view, Vector3(-37, -35, 0), Color("#fff3da"), 1.13)
	_light(view, Vector3(-20, 144, 0), Color("#c7f5ff"), 0.84)
	var camera := Camera3D.new()
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.size = 4.65
	view.add_child(camera)
	camera.position = Vector3(0, 2.4, 7.6)
	camera.look_at(Vector3(0, 1.87, 0))
	if not transparent:
		var shadow := MeshInstance3D.new()
		shadow.name = "GroundShadow"
		var plane := QuadMesh.new()
		plane.size = Vector2(3.65, 0.62)
		shadow.mesh = plane
		shadow.position = Vector3(0, -0.049, -0.52)
		var mat := ShaderMaterial.new()
		var shader := Shader.new()
		shader.code = """shader_type spatial;
			render_mode unshaded, depth_draw_never;
			void fragment(){
				ALBEDO = vec3(0.18, 0.12, 0.09);
				ALPHA = 0.23 * pow(1.0 - smoothstep(0., 0.5, length(UV - vec2(0.5))), 1.45);
			}"""
		mat.shader = shader
		shadow.material_override = mat
		view.add_child(shadow)
	return view


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or not args[0] in ["glb", "portrait", "movie"]:
		_fail("Expected a render mode and a private job path.")
		return
	var mode := args[0]
	var folder := args[1].get_base_dir()
	var job = JSON.parse_string(FileAccess.get_file_as_string(args[1]))
	if not job is Dictionary or not job.get("spec") is Dictionary:
		_fail("Invalid model description.")
		return
	var object_only: bool = job.spec.get("object_only", false) is bool and job.spec.get("object_only", false)
	var actor = ObjectModel.new() if object_only else Rig.new()
	actor.name = "BEAN_Object" if object_only else "BEAN_LYF"
	actor.set_process(false)
	if mode == "glb":
		root.add_child(actor)
		actor.build(job.spec)
		if object_only and not actor.valid:
			_fail("An object needs 1–12 valid geometric parts.")
			return
		await process_frame
		await process_frame
		var result: Error = actor.export_glb(folder.path_join("character.glb"))
		if result != OK:
			_fail("GLB export: " + error_string(result))
			return
		quit()
		return
	if DisplayServer.get_name() == "headless":
		_fail("A Windows rendering driver is required for pixel output.")
		return
	root.unfocusable = true
	root.position = Vector2i(-32000, -32000)
	Engine.max_fps = 0
	var portrait := mode == "portrait"
	var view := _stage(1024 if portrait else 720, portrait)
	view.add_child(actor)
	actor.build(job.spec)
	if object_only:
		if not actor.valid:
			_fail("An object needs 1–12 valid geometric parts.")
			return
		actor.position.y = 1.87
		if not portrait:
			var shadow := view.get_node("GroundShadow") as MeshInstance3D
			shadow.position.y = 1.87 - actor.half_height - 0.049
			shadow.scale.x = clampf(actor.radius / 1.3, 0.18, 1.20)
	actor.set_process(false)
	var frames := 3 if portrait else int(job.frames)
	var envelope: Array = job.get("envelope", [])
	var fps := float(job.get("fps", 24))
	var envelope_fps := float(job.get("envelope_fps", 30))
	if frames < 1 or frames > 1440 or fps < 1.0:
		_fail("Invalid animation length.")
		return
	if not object_only and not envelope.is_empty():
		actor.react("speaking")
	await process_frame
	await RenderingServer.frame_post_draw
	for i in range(frames):
		var path: String
		if portrait:
			actor.rotation.y = [0.0, PI * 0.5, PI][i]
			path = ["portrait.png", "side.png", "back.png"][i]
			# A portrait should never catch a blink, regardless of the idle phase.
			if not object_only:
				for item in actor._eyes:
					item.eye.scale.y = 1.0
		else:
			var position := float(i) / maxi(frames - 1, 1)
			actor.rotation.y = TAU * smoothstep(0.075, 0.926, position)
			if object_only:
				# A slight change in framing also reveals a rotationally symmetric object.
				view.get_camera_3d().size = 4.65 + 0.26 * sin(PI * position)
			else:
				var index := floori(i / fps * envelope_fps)
				actor.set_speech(float(envelope[index]) if index < envelope.size() else 0.0)
				actor._process(1.0 / fps)
			path = "frame-%05d.png" % i
		await process_frame
		await RenderingServer.frame_post_draw
		var image := view.get_texture().get_image()
		if image == null or image.is_empty() or image.save_png(folder.path_join(path)) != OK:
			_fail("Could not save a rendered frame.")
			return
	quit()
