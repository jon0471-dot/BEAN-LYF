extends SceneTree
## Native Godot integration, run with an actual display driver. No desktop inputs.

var _failed := false
var _returns := 0
var _stops := 0


func _initialize() -> void:
	_run.call_deferred()


func _check(ok: bool, label: String) -> void:
	print("PASS " if ok else "FAIL ", label)
	if not ok:
		_failed = true


func _click(target: Window, at: Vector2) -> void:
	for pressed in [true, false]:
		var event := InputEventMouseButton.new()
		event.button_index = MOUSE_BUTTON_LEFT
		event.position = at
		event.pressed = pressed
		target.push_input(event, true)


func _run() -> void:
	if DisplayServer.get_name() == "headless":
		push_error("The floating window check requires a native graphics driver.")
		quit(1)
		return
	var floating := preload("res://floating.gd").new()
	root.add_child(floating)
	floating.return_requested.connect(func(): _returns += 1)
	floating.stop_requested.connect(func(): _stops += 1)
	_check(not floating.visible, "Starts hidden")
	floating.show_companion({"ears":"long", "scarf":true, "spots":true}, "Pip")
	floating.position = Vector2i(-30000, -30000)
	await process_frame
	await process_frame
	_check(floating.get_window_id() != root.get_window_id() and not floating.is_embedded(),
			"Independent native window")
	_check(floating.transparent and floating.transparent_bg and floating.always_on_top,
			"Transparent and always on top")
	_check(floating._stop.get_global_rect().end.y < floating.size.y and floating._stop.is_visible_in_tree(),
			"Stop button in bounds")
	floating.react("speaking")
	floating.set_speech(0.82)
	await create_timer(0.20).timeout
	_check(floating.rig.mouth.get_blend_shape_value(0) > 0.62, "Mouth follows speech")
	await RenderingServer.frame_post_draw
	var image := floating.get_texture().get_image()
	_check(image.get_pixel(0, 0).a < 0.01 and image.get_pixel(120, 120).a > 0.99,
			"Transparent corner and opaque character")
	root.mode = Window.MODE_MINIMIZED
	await create_timer(0.32).timeout
	_check(root.mode == Window.MODE_MINIMIZED and floating.visible
			and DisplayServer.window_can_draw(floating.get_window_id()), "Drawable with the main window minimized")
	var key := InputEventKey.new()
	key.keycode = KEY_ESCAPE
	key.pressed = true
	floating.window_input.emit(key)
	_click(floating, floating._stop.get_global_rect().get_center())
	_check(_stops == 2, "Esc and Stop routes")
	_click(floating, floating._open.get_global_rect().get_center())
	_click(floating, Vector2(120, 120))
	floating.close_requested.emit()
	_check(_returns == 3, "Name button, character click and window close routes")
	floating.hide_companion()
	_check(not floating.visible and not floating.rig.is_processing(), "Hidden rig stops processing")
	floating.show_companion({"ears":"round", "wings":true, "horns":true, "robot":true},
			"A much longer name for the companion")
	floating.position = Vector2i(-30000, -30000)
	await create_timer(0.2).timeout
	_check(floating._stop.get_global_rect().end.x < floating.size.x, "Long name keeps Stop in reach")
	floating.hide_companion()
	floating.queue_free()
	await process_frame
	quit(1 if _failed else 0)
