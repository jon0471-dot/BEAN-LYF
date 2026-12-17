extends Window
## A separate native window in the same Godot process. No worker or permissions.

signal return_requested
signal stop_requested

const Rig := preload("res://rig.gd")
const UI := preload("res://ui.gd")
const DIMENSIONS := Vector2i(242, 288)

var rig := Rig.new()
var _ui := UI.new()
var _open: Button
var _stop: Button
var _initial_position := true
var _armed := false
var _origin := Vector2.ZERO
var _mood_time := 0.0


func _init() -> void:
	visible = false
	force_native = true
	transient = false
	always_on_top = true
	borderless = true
	unresizable = true
	transparent = true
	transparent_bg = true
	own_world_3d = true
	msaa_3d = Viewport.MSAA_4X
	title = "BEAN LYF Companion"
	size = DIMENSIONS


func _ready() -> void:
	var camera := Camera3D.new()
	add_child(camera)
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.size = 5.24
	camera.position = Vector3(0, 2.16, 7.6)
	camera.look_at(Vector3(0, 1.59, 0))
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
		add_child(light)
	add_child(rig)
	rig.rotation.y = -0.13
	rig.set_process(false)
	add_child(_ui)
	_ui.init_theme()
	_ui.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_ui.mouse_default_cursor_shape = Control.CURSOR_DRAG
	_ui.gui_input.connect(_pointer)
	var bar := _ui.panel(_ui, Color("f8faf4"), 22, Color("d5e2d8"), 4, 4)
	bar.position = Vector2(10, 237)
	bar.size = Vector2(222, 42)
	var surface := bar.get_theme_stylebox("panel") as StyleBoxFlat
	surface.shadow_color = Color("102c2542")
	surface.shadow_size = 5
	surface.shadow_offset = Vector2(0, 2)
	var row := _ui.box(bar, false, 3)
	_open = _ui.button(row,"Open",_request_return,"ghost","chat",32,14)
	_open.clip_text = true
	_open.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_open.tooltip_text = "Return to BEAN LYF"
	_ui.grow(_open)
	_stop = _ui.button(row,"Stop",_request_stop,"warn","pause",32,14)
	_stop.tooltip_text = "Stop the current task and speech (Esc)"
	close_requested.connect(_request_return)
	window_input.connect(_key)
	focus_exited.connect(func(): _armed = false)
	set_process(false)


func show_companion(spec: Dictionary, companion_name := "") -> void:
	if not is_node_ready():
		show_companion.call_deferred(spec, companion_name)
		return
	if _initial_position or DisplayServer.get_screen_from_rect(Rect2i(position, size)) < 0:
		var work := DisplayServer.screen_get_usable_rect(get_parent().get_window().current_screen)
		position = work.end - DIMENSIONS - Vector2i(28, 20)
		_initial_position = false
	_open.text = "Open" if companion_name.strip_edges().is_empty() else companion_name.strip_edges()
	title = "BEAN LYF · " + _open.text
	_mood_time = 0.0
	rig.build(spec)
	rig.set_process(true)
	set_process(true)
	show()
	react("curiosity", 1.5)


func hide_companion() -> void:
	_armed = false
	set_process(false)
	rig.set_process(false)
	rig.set_speech(0)
	hide()


func react(emotion: String, duration := 3.0) -> void:
	if visible:
		_mood_time = duration
		rig.react(emotion)


func set_speech(amount: float) -> void:
	if visible:
		rig.set_speech(amount)


func _process(delta: float) -> void:
	if _mood_time > 0.0:
		_mood_time -= delta
		if _mood_time <= 0.0:
			rig.react("calm")
	var point := get_mouse_position() / Vector2(size)
	if Rect2(0, 0, 1, 1).has_point(point):
		rig.look_at_point((point.x - 0.5) * 1.6, (point.y - 0.42) * 1.5)
	else:
		rig.look_at_point(0, 0)


func _pointer(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_origin = event.position
			_armed = true
		elif _armed:
			_armed = false
			_request_return()
	elif event is InputEventMouseMotion and _armed and _origin.distance_to(event.position) >= 5:
		_armed = false
		start_drag()


func _key(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_ESCAPE:
		set_input_as_handled()
		_request_stop()


func _request_return() -> void:
	_armed = false
	return_requested.emit()


func _request_stop() -> void:
	_armed = false
	set_speech(0)
	react("calm")
	stop_requested.emit()
