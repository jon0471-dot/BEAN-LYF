extends Control
## Visual-only 2D preview; never owns creature state or Life Engine behaviour.
## Renders hierarchical components with rotation and sampled animations.
## Emits drag signals so the Forge editor can update the blueprint.
signal component_clicked(index: int)
signal component_moved(index: int, new_x: float, new_y: float)
signal component_resized(index: int, new_width: float, new_height: float)
signal component_rotated(index: int, new_rotation: float)
signal drag_finished

const AnimationData = preload("res://scripts/forge/animation.gd")

var blueprint: Dictionary = {}
var animate := false
var elapsed := 0.0
var selected_index := -1
var animation: Dictionary = {}
var playing := false
var play_time := 0.0
var reduced_motion := false
var _drag_index := -1
var _drag_mode := ""
var _drag_start_mouse := Vector2.ZERO
var _drag_start := {}

func _ready() -> void:
	custom_minimum_size = Vector2(300, 300)
	mouse_filter = Control.MOUSE_FILTER_STOP
	set_process(false)

func show_blueprint(value: Dictionary) -> void:
	blueprint = value.duplicate(true)
	queue_redraw()

func set_idle(enabled: bool) -> void:
	animate = enabled
	elapsed = 0.0
	_update_processing()
	queue_redraw()

func set_animation(anim: Dictionary) -> void:
	animation = anim.duplicate(true) if typeof(anim) == TYPE_DICTIONARY else {}
	play_time = 0.0
	queue_redraw()

func set_playing(enabled: bool) -> void:
	playing = enabled
	_update_processing()
	queue_redraw()

func set_reduced_motion(enabled: bool) -> void:
	reduced_motion = enabled
	_update_processing()
	queue_redraw()

func set_selected(index: int) -> void:
	selected_index = index
	queue_redraw()

func _update_processing() -> void:
	set_process((animate or playing) and not reduced_motion)

func _process(delta: float) -> void:
	elapsed += delta
	play_time += delta
	queue_redraw()

func _effective_part(part: Dictionary) -> Dictionary:
	var result: Dictionary = part.duplicate(true)
	if playing and not animation.is_empty() and not reduced_motion:
		var overrides: Dictionary = AnimationData.sample(animation, play_time)
		if overrides.has(part.id):
			for property in overrides[part.id]:
				result[property] = overrides[part.id][property]
	return result

func _world_transform(part: Dictionary, visited: Dictionary) -> Dictionary:
	var local := Vector2(float(part.get("x", 0.0)), float(part.get("y", 0.0)))
	var local_rot: float = float(part.get("rotation", 0.0))
	var parent_id: String = part.get("parent_id", "")
	if parent_id.is_empty() or visited.has(part.id):
		return {"pos": local, "rot": local_rot}
	var components: Array = blueprint.get("components", [])
	var parent: Dictionary = {}
	for candidate in components:
		if typeof(candidate) == TYPE_DICTIONARY and candidate.get("id") == parent_id:
			parent = candidate
			break
	if parent.is_empty():
		return {"pos": local, "rot": local_rot}
	visited[part.id] = true
	var parent_world: Dictionary = _world_transform(parent, visited)
	var parent_pos: Vector2 = parent_world.pos
	var parent_rot: float = parent_world.rot
	return {"pos": parent_pos + local.rotated(deg_to_rad(parent_rot)), "rot": parent_rot + local_rot}

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color("0b1722"))
	var center := size / 2.0
	for i in range(-5, 6):
		draw_line(Vector2(center.x + i * 40, 0), Vector2(center.x + i * 40, size.y), Color("182c39"))
		draw_line(Vector2(0, center.y + i * 40), Vector2(size.x, center.y + i * 40), Color("182c39"))
	var offset := Vector2(0, sin(elapsed * 2.0) * 4.0) if (animate and not reduced_motion) else Vector2.ZERO
	var components: Array = blueprint.get("components", [])
	for index in range(components.size()):
		var part: Dictionary = _effective_part(components[index])
		var world: Dictionary = _world_transform(part, {})
		var polygon := _polygon(part, center + offset + world.pos, float(world.rot))
		if polygon.size() < 3:
			continue
		var color := Color.html(part.color)
		draw_colored_polygon(polygon, color)
		if part.pattern == "stripes": _stripes(polygon, color.darkened(0.35))
		elif part.pattern == "dots": _dots(polygon, color.darkened(0.35))
		if index == selected_index:
			var outline := PackedVector2Array(polygon)
			outline.append(polygon[0])
			draw_polyline(outline, Color("39e6d0"), 2.0)
			var pos: Vector2 = center + offset + world.pos
			var half := Vector2(float(part.width), float(part.height)) / 2.0
			var resize_handle: Vector2 = pos + Vector2(half.x, half.y).rotated(deg_to_rad(float(world.rot)))
			var rotate_handle: Vector2 = pos + Vector2(0, -half.y - 20.0).rotated(deg_to_rad(float(world.rot)))
			draw_circle(resize_handle, 6.0, Color("39e6d0"))
			draw_circle(rotate_handle, 6.0, Color("9278ff"))

func _polygon(part: Dictionary, origin: Vector2, rotation_deg: float) -> PackedVector2Array:
	var points := PackedVector2Array()
	var half := Vector2(float(part.width), float(part.height)) / 2.0
	var rot := deg_to_rad(rotation_deg)
	if part.shape == "ellipse":
		for i in range(32):
			var angle := TAU * i / 32.0
			points.append(origin + Vector2(cos(angle) * half.x, sin(angle) * half.y).rotated(rot))
	elif part.shape == "rectangle":
		points = PackedVector2Array([origin + Vector2(-half.x, -half.y).rotated(rot), origin + Vector2(half.x, -half.y).rotated(rot), origin + Vector2(half.x, half.y).rotated(rot), origin + Vector2(-half.x, half.y).rotated(rot)])
	elif part.shape == "triangle":
		points = PackedVector2Array([origin + Vector2(0, -half.y).rotated(rot), origin + Vector2(half.x, half.y).rotated(rot), origin + Vector2(-half.x, half.y).rotated(rot)])
	else:
		for p in part.points: points.append(origin + Vector2(float(p[0]) * half.x, float(p[1]) * half.y).rotated(rot))
	return points

func _hit_index(point: Vector2) -> int:
	var center := size / 2.0
	var components: Array = blueprint.get("components", [])
	for index in range(components.size() - 1, -1, -1):
		var part: Dictionary = components[index]
		var world: Dictionary = _world_transform(part, {})
		var polygon := _polygon(part, center + world.pos, float(world.rot))
		if polygon.size() >= 3 and Geometry2D.is_point_in_polygon(point, polygon):
			return index
	return -1

func _gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var button := event as InputEventMouseButton
		if button.button_index == MOUSE_BUTTON_LEFT:
			if button.pressed:
				var hit := _hit_index(button.position)
				if hit >= 0:
					selected_index = hit
					component_clicked.emit(hit)
					_drag_index = hit
					_drag_start_mouse = button.position
					var part: Dictionary = blueprint.components[hit]
					_drag_start = {"x": float(part.x), "y": float(part.y), "width": float(part.width), "height": float(part.height), "rotation": float(part.get("rotation", 0.0))}
					var world: Dictionary = _world_transform(part, {})
					var center := size / 2.0
					var pos: Vector2 = center + world.pos
					var half := Vector2(float(part.width), float(part.height)) / 2.0
					var resize_handle: Vector2 = pos + Vector2(half.x, half.y).rotated(deg_to_rad(float(world.rot)))
					var rotate_handle: Vector2 = pos + Vector2(0, -half.y - 20.0).rotated(deg_to_rad(float(world.rot)))
					if button.position.distance_to(resize_handle) < 12.0:
						_drag_mode = "resize"
					elif button.position.distance_to(rotate_handle) < 12.0:
						_drag_mode = "rotate"
					else:
						_drag_mode = "move"
					accept_event()
				else:
					selected_index = -1
					component_clicked.emit(-1)
					queue_redraw()
			else:
				if _drag_index >= 0:
					drag_finished.emit()
				_drag_index = -1
				_drag_mode = ""
	elif event is InputEventMouseMotion and _drag_index >= 0:
		var motion := event as InputEventMouseMotion
		var delta := motion.position - _drag_start_mouse
		if _drag_mode == "move":
			component_moved.emit(_drag_index, clampf(float(_drag_start.x) + delta.x, -500.0, 500.0), clampf(float(_drag_start.y) + delta.y, -500.0, 500.0))
		elif _drag_mode == "resize":
			component_resized.emit(_drag_index, clampf(float(_drag_start.width) + delta.x, 1.0, 500.0), clampf(float(_drag_start.height) + delta.y, 1.0, 500.0))
		elif _drag_mode == "rotate":
			var part: Dictionary = blueprint.components[_drag_index]
			var world: Dictionary = _world_transform(part, {})
			var center := size / 2.0
			var to_start: Vector2 = _drag_start_mouse - (center + world.pos)
			var to_now: Vector2 = motion.position - (center + world.pos)
			var angle_delta := rad_to_deg(to_now.angle() - to_start.angle())
			var new_rot := wrapf(float(_drag_start.rotation) + angle_delta, -180.0, 180.0)
			component_rotated.emit(_drag_index, new_rot)
		accept_event()

func _stripes(poly: PackedVector2Array, color: Color) -> void:
	var min_y := INF
	var max_y := -INF
	for p in poly:
		min_y = minf(min_y, p.y)
		max_y = maxf(max_y, p.y)
	var y := min_y + 10.0
	while y < max_y:
		var intersections: Array[float] = []
		for i in range(poly.size()):
			var a := poly[i]
			var b := poly[(i + 1) % poly.size()]
			if (a.y <= y and b.y > y) or (b.y <= y and a.y > y):
				intersections.append(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y))
		intersections.sort()
		for i in range(0, intersections.size() - 1, 2):
			draw_line(Vector2(intersections[i], y), Vector2(intersections[i + 1], y), color, 2.0)
		y += 14.0

func _dots(poly: PackedVector2Array, color: Color) -> void:
	var bounds := Rect2(poly[0], Vector2.ZERO)
	for p in poly: bounds = bounds.expand(p)
	var y := bounds.position.y + 10.0
	while y < bounds.end.y:
		var x := bounds.position.x + 10.0
		while x < bounds.end.x:
			var p := Vector2(x, y)
			if Geometry2D.is_point_in_polygon(p, poly): draw_circle(p, 2.0, color)
			x += 16.0
			y += 16.0
