extends Control

const Rig := preload("res://rig.gd")
var rig := Rig.new()
var view := SubViewport.new()
var camera := Camera3D.new()
var image_view := TextureRect.new()
var layer := SubViewportContainer.new()
var yaw := -0.13
var dragging := false
var last_pos := Vector2.ZERO
var mood_time := 0.0
var default_color := Color("c9e4d8")
var flat := false
var big := false

func _ready() -> void:
	clip_contents = true
	mouse_default_cursor_shape = CURSOR_DRAG
	layer.stretch = true
	layer.mouse_filter = MOUSE_FILTER_IGNORE
	add_child(layer)
	layer.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	view.transparent_bg = true
	view.own_world_3d = true
	view.msaa_3d = Viewport.MSAA_4X
	layer.add_child(view)
	view.add_child(camera)
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.position = Vector3(0,2.43,7.6)
	camera.look_at(Vector3(0,1.86,0))
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color.TRANSPARENT
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("e7ebff")
	env.ambient_light_energy = 0.64
	camera.environment = env
	for source in [[-37,-35,1.08,"fff3da"],[-20,144,0.8,"c7f5ff"]]:
		var light := DirectionalLight3D.new()
		light.rotation_degrees = Vector3(source[0],source[1],0)
		light.light_energy = source[2]
		light.light_color = Color(source[3])
		view.add_child(light)
	view.add_child(rig)
	rig.build({})
	rig.rotation.y = yaw
	add_child(image_view)
	image_view.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	image_view.offset_top = 90
	image_view.offset_bottom = -87
	image_view.offset_left = 36
	image_view.offset_right = -36
	image_view.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	image_view.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	image_view.mouse_filter = MOUSE_FILTER_IGNORE
	image_view.hide()
	resized.connect(_fit)
	_fit()


func _fit() -> void:
	camera.size = (4.65 if big else 5.65) * maxf(1.0, 0.88 * size.y / maxf(1.0, size.x))
	queue_redraw()


func display(spec: Dictionary) -> void:
	rig.build(spec)
	default_color = Color("c9e4d8").lerp(Color(spec.get("color","#74d7b7")),0.095)
	yaw = -0.13
	rig.rotation.y = yaw
	picture("")
	queue_redraw()


func picture(path: String) -> void:
	flat = not path.is_empty()
	if flat:
		var img := Image.load_from_file(path)
		if img == null:
			flat = false
		else:
			image_view.texture = ImageTexture.create_from_image(img)
	image_view.visible = flat
	layer.visible = not flat
	view.render_target_update_mode = SubViewport.UPDATE_DISABLED if flat else SubViewport.UPDATE_WHEN_VISIBLE
	queue_redraw()


func react(emotion: String, duration:=3.0) -> void:
	rig.react(emotion)
	mood_time = duration


func _process(delta: float) -> void:
	if mood_time > 0:
		mood_time -= delta
		if mood_time <= 0:
			rig.react("calm")
	rig.rotation.y = lerp_angle(rig.rotation.y, yaw, minf(1.0,delta*14))
	var p := get_local_mouse_position()/size
	rig.look_at_point(clampf((p.x-0.5)*1.3,-1,1),clampf((p.y-0.45)*1.3,-1,1))


func _gui_input(event: InputEvent) -> void:
	if flat:
		return
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		dragging = event.pressed
		if dragging:
			last_pos = event.position
		elif last_pos.distance_to(event.position)<4:
			react("playful")
	if dragging and event is InputEventMouseMotion:
		yaw += event.relative.x*0.013


func _star(p: Vector2, s: float, tint: Color) -> void:
	var points := PackedVector2Array()
	for i in 8:
		var v := Vector2.from_angle(i*PI/4.0)
		points.append(p+v*s*(1.0 if i%2==0 else 0.30)*Vector2(0.82,1.0))
	draw_colored_polygon(points,tint)


func _draw() -> void:
	var s := size
	var mid := s*Vector2(0.5,0.485)
	var d := minf(s.x,s.y)
	var box := StyleBoxFlat.new()
	box.set_corner_radius_all(28)
	box.bg_color = default_color
	draw_style_box(box,Rect2(Vector2.ZERO,s))
	var radius := d*0.4
	for i in range(52):
		var k := float(i)/52.0
		draw_circle(mid,radius*(1.0-0.98*k),Color(1,1,0.93,0.011),true,-1,true)
	var milk := Color(1,1,0.94,0.54)
	draw_arc(mid,d*0.43,-2.8,0.03,112,milk,1.5,true)
	draw_arc(mid,d*0.43,0.28,2.76,112,milk,1.5,true)
	for spot in [[0.17,0.33,14],[0.19,0.37,5],[0.83,0.56,10],[0.75,0.23,7],[0.26,0.66,7]]:
		_star(s*Vector2(spot[0],spot[1]),spot[2],Color("fff8d8"))
	for spot in [[0.24,0.2,4],[0.88,0.33,5],[0.11,0.61,3],[0.78,0.68,3]]:
		draw_circle(s*Vector2(spot[0],spot[1]),spot[2],milk,true,-1,true)
	if flat:
		return
	var floor_y := s.y*(0.50+1.84/camera.size)
	draw_set_transform(Vector2(s.x*0.5,floor_y),0,Vector2(1,0.15))
	for i in range(26):
		var a := 1.0-float(i)/26.0
		draw_circle(Vector2.ZERO,d*(0.07+0.18*a),Color(0.07,0.24,0.19,0.012),true,-1,true)
